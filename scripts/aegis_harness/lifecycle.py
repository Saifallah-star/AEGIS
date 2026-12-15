"""Lifecycle operations: crash recovery, heartbeats, parallel run waves, watch, status, and stop IPC."""

from __future__ import annotations

from concurrent.futures import Future, ThreadPoolExecutor, as_completed
from contextlib import contextmanager
from dataclasses import dataclass, field
import logging
import os
from pathlib import Path
import select
import signal
import subprocess
import sys
import threading
import time
from typing import Any, Iterator, Optional, TextIO

from .config import HarnessConfig
from .models import (
    EXIT_ERROR,
    EXIT_ESCALATED,
    EXIT_OK,
    LockInfo,
    REASON_ABORTED_BY_USER,
    REASON_STALE_LOCK_CRASH,
    ReadyTicket,
    ReflectRecord,
    RunRecord,
    WatcherPidInfo,
    utc_now_iso,
)
from .orchestrator import HeartbeatFactory, ReflectCallback, TicketLifecycleOrchestrator
from .providers import BacklogProvider
from .reflect import ReflectRunner, cleanup_temporary_reflect_artifacts
from .runner import CommandRunner
from .stage_runner import StageRunner
from .workspace import HostCommandError, LockAlreadyHeldError, WorkspaceManager

LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True)
class StaleLockRecoveryResult:
    ticket_id: str
    slug: str
    action: str  # "stale_lock_crash" | "reflect_crash_warning"
    preserved_worktree: Optional[str] = None


def _resolve_repo_path(repo_root: Path, raw_path: Optional[str]) -> Optional[Path]:
    if not raw_path:
        return None
    candidate = Path(raw_path)
    return candidate if candidate.is_absolute() else (repo_root / candidate)


def _extract_latest_review_path(record_dict: Optional[dict[str, Any]]) -> Optional[str]:
    if not isinstance(record_dict, dict):
        return None
    attempts = record_dict.get("attempts")
    if not isinstance(attempts, list):
        return None
    latest: Optional[str] = None
    for att in attempts:
        if not isinstance(att, dict):
            continue
        qual = att.get("quality")
        if isinstance(qual, dict) and isinstance(qual.get("review_path"), str) and qual["review_path"]:
            latest = qual["review_path"]
    return latest


def recover_stale_locks(
    *,
    workspace: WorkspaceManager,
    provider: BacklogProvider,
    stdout: Optional[TextIO] = None,
    stderr: Optional[TextIO] = None,
) -> list[StaleLockRecoveryResult]:
    """Scan `.aegis/locks/*.lock` under `.aegis/state.lock` and recover dead-PID locks exactly once.

    - If `lock.stage == "reflect"` AND `.aegis/runs/<slug>.json` already has
      `final_status == "ready_for_human_merge"`: sets `reflect.status = "warning"`,
      `reflect.error = "watcher_crashed_during_reflect"`, removes temporary reflect
      worktree/branch and stale lockfile without escalating the approved PR.
    - Otherwise: executes Escalation (`stale_lock_crash`), preserving the Ticket
      worktree, updating `.aegis/runs/<slug>.json`, calling best-effort
      `provider.escalate_ticket(...)`, and deleting the stale lockfile.
    """
    recovered: list[StaleLockRecoveryResult] = []
    with workspace.state_lock():
        for lock_path, lock_info in workspace.list_ticket_locks():
            if lock_info is None:
                continue
            if workspace.is_pid_alive(lock_info.pid):
                continue

            existing_record = workspace.read_run_record(lock_info.slug)
            if (
                lock_info.stage == "reflect"
                and isinstance(existing_record, dict)
                and existing_record.get("final_status") == "ready_for_human_merge"
            ):
                reflect_dict = existing_record.get("reflect")
                if not isinstance(reflect_dict, dict):
                    reflect_dict = ReflectRecord().to_dict()
                reflect_dict["status"] = "warning"
                reflect_dict["error"] = "watcher_crashed_during_reflect"
                existing_record["reflect"] = reflect_dict
                if not existing_record.get("finished_at"):
                    existing_record["finished_at"] = utc_now_iso()
                workspace.atomic_write_json(
                    workspace.run_record_path(lock_info.slug),
                    existing_record,
                )
                cleanup_temporary_reflect_artifacts(
                    workspace,
                    lock_info.slug,
                    reflect_worktree_path=lock_info.reflect_worktree_path,
                    reflect_branch=lock_info.reflect_branch,
                )
                ticket_wt_candidate = (
                    _resolve_repo_path(workspace.repo_root, lock_info.worktree_path)
                    or workspace.worktree_path(lock_info.slug)
                )
                if ticket_wt_candidate.exists():
                    workspace.remove_worktree(ticket_wt_candidate)
                if provider.supports_remote_push:
                    ticket_branch = (
                        existing_record.get("branch")
                        or lock_info.branch
                        or f"aegis/{lock_info.slug}"
                    )
                    if isinstance(ticket_branch, str) and workspace.branch_exists(ticket_branch):
                        workspace.delete_branch(ticket_branch)
                lock_path.unlink(missing_ok=True)
                msg = (
                    f"Recovered dead-PID reflect lock for {lock_info.ticket_id} "
                    f"(kept ready_for_human_merge; reflect warning recorded)."
                )
                LOGGER.warning(msg)
                if stdout is not None:
                    print(msg, file=stdout, flush=True)
                recovered.append(
                    StaleLockRecoveryResult(
                        ticket_id=lock_info.ticket_id,
                        slug=lock_info.slug,
                        action="reflect_crash_warning",
                        preserved_worktree=None,
                    )
                )
                continue

            if (
                lock_info.stage == "reflect"
                and isinstance(existing_record, dict)
                and existing_record.get("final_status") == "escalated"
            ):
                reflect_dict = existing_record.get("reflect")
                if not isinstance(reflect_dict, dict):
                    reflect_dict = ReflectRecord().to_dict()
                reflect_dict["status"] = "warning"
                reflect_dict["error"] = "watcher_crashed_during_reflect"
                existing_record["reflect"] = reflect_dict
                if not existing_record.get("finished_at"):
                    existing_record["finished_at"] = utc_now_iso()
                workspace.atomic_write_json(
                    workspace.run_record_path(lock_info.slug),
                    existing_record,
                )
                cleanup_temporary_reflect_artifacts(
                    workspace,
                    lock_info.slug,
                    reflect_worktree_path=lock_info.reflect_worktree_path,
                    reflect_branch=lock_info.reflect_branch,
                )
                lock_path.unlink(missing_ok=True)
                orig_reason = existing_record.get("escalation_reason")
                preserved_wt = existing_record.get("preserved_worktree")
                msg = (
                    f"Recovered dead-PID reflect lock for already-escalated {lock_info.ticket_id} "
                    f"(preserved escalation_reason={orig_reason}; reflect warning recorded)."
                )
                LOGGER.warning(msg)
                if stdout is not None:
                    print(msg, file=stdout, flush=True)
                recovered.append(
                    StaleLockRecoveryResult(
                        ticket_id=lock_info.ticket_id,
                        slug=lock_info.slug,
                        action="reflect_crash_warning",
                        preserved_worktree=preserved_wt if isinstance(preserved_wt, str) else None,
                    )
                )
                continue

            # Standard stale_lock_crash escalation
            if lock_info.stage == "reflect":
                cleanup_temporary_reflect_artifacts(
                    workspace,
                    lock_info.slug,
                    reflect_worktree_path=lock_info.reflect_worktree_path,
                    reflect_branch=lock_info.reflect_branch,
                )

            wt_candidate = (
                _resolve_repo_path(workspace.repo_root, lock_info.worktree_path)
                or workspace.worktree_path(lock_info.slug)
            )
            preserved_rel: Optional[str] = None
            preserved_abs: Optional[Path] = None
            if wt_candidate.exists():
                preserved_abs = wt_candidate
                try:
                    preserved_rel = wt_candidate.relative_to(workspace.repo_root).as_posix()
                except ValueError:
                    preserved_rel = str(wt_candidate)

            branch = (
                (existing_record.get("branch") if isinstance(existing_record, dict) else None)
                or lock_info.branch
                or f"aegis/{lock_info.slug}"
            )
            spec_path = (
                str(existing_record.get("spec") or "")
                if isinstance(existing_record, dict)
                else ""
            )
            pr_ref = (
                existing_record.get("pr_ref")
                if isinstance(existing_record, dict)
                else None
            )
            latest_review_path = _extract_latest_review_path(existing_record)
            now = utc_now_iso()

            run_record_path = workspace.run_record_path(lock_info.slug)
            if isinstance(existing_record, dict):
                record_dict = dict(existing_record)
                record_dict["final_status"] = "escalated"
                record_dict["escalation_reason"] = REASON_STALE_LOCK_CRASH
                record_dict["preserved_worktree"] = preserved_rel
                record_dict["finished_at"] = now
                if not isinstance(record_dict.get("host_errors"), list):
                    record_dict["host_errors"] = []
                if not isinstance(record_dict.get("reflect"), dict) or record_dict["reflect"].get(
                    "status"
                ) not in ("completed", "warning"):
                    record_dict["reflect"] = ReflectRecord(
                        status="skipped",
                        summary=f"skipped_for_{REASON_STALE_LOCK_CRASH}",
                    ).to_dict()
                workspace.atomic_write_json(run_record_path, record_dict)
            else:
                fresh = RunRecord(
                    ticket_id=lock_info.ticket_id,
                    slug=lock_info.slug,
                    provider=provider.name,
                    spec=spec_path,
                    branch=branch,
                    pr_ref=pr_ref,
                    final_status="escalated",
                    escalation_reason=REASON_STALE_LOCK_CRASH,
                    preserved_worktree=preserved_rel,
                    started_at=lock_info.started_at,
                    finished_at=now,
                    reflect=ReflectRecord(
                        status="skipped",
                        summary=f"skipped_for_{REASON_STALE_LOCK_CRASH}",
                    ),
                )
                record_dict = fresh.to_dict()
                workspace.write_run_record(fresh)

            synthetic_ticket = ReadyTicket(
                ticket_id=lock_info.ticket_id,
                slug=lock_info.slug,
                title=lock_info.ticket_id,
                body="",
                spec_path=spec_path,
                branch=branch,
                provider=provider.name,
            )
            try:
                provider.escalate_ticket(
                    ticket=synthetic_ticket,
                    reason=REASON_STALE_LOCK_CRASH,
                    run_record_path=run_record_path,
                    worktree_path=preserved_abs,
                    pr_ref=pr_ref,
                    latest_review_path=latest_review_path,
                )
            except Exception as exc:
                err_msg = f"Provider stale_lock_crash escalation handoff failed: {exc}"
                LOGGER.warning("%s (ticket=%s)", err_msg, lock_info.ticket_id)
                if stderr is not None:
                    print(f"Warning: {err_msg}", file=stderr, flush=True)
                record_dict.setdefault("host_errors", []).append(err_msg)
                workspace.atomic_write_json(run_record_path, record_dict)

            lock_path.unlink(missing_ok=True)
            msg = (
                f"Recovered stale dead-PID lock for {lock_info.ticket_id} "
                f"-> escalated ({REASON_STALE_LOCK_CRASH})."
            )
            LOGGER.warning(msg)
            if stdout is not None:
                print(msg, file=stdout, flush=True)
            recovered.append(
                StaleLockRecoveryResult(
                    ticket_id=lock_info.ticket_id,
                    slug=lock_info.slug,
                    action=REASON_STALE_LOCK_CRASH,
                    preserved_worktree=preserved_rel,
                )
            )
    return recovered


# ------------------------------------------------------------------
# Background Heartbeat Updater
# ------------------------------------------------------------------


def make_heartbeat_factory(
    workspace: WorkspaceManager,
    interval_seconds: float,
) -> HeartbeatFactory:
    """Create a HeartbeatFactory that refreshes `.aegis/locks/<slug>.lock` every `interval_seconds`."""
    interval = max(0.05, float(interval_seconds))

    @contextmanager
    def _heartbeat_ctx(slug: str) -> Iterator[None]:
        stop_event = threading.Event()

        def _beat_loop() -> None:
            while not stop_event.wait(interval):
                try:
                    updated = workspace.update_ticket_lock(slug, heartbeat_at=utc_now_iso())
                    if updated is None:
                        return
                except OSError:
                    pass

        thread = threading.Thread(
            target=_beat_loop,
            name=f"aegis-heartbeat-{slug}",
            daemon=True,
        )
        thread.start()
        try:
            yield
        finally:
            stop_event.set()
            thread.join(timeout=2.0)

    return _heartbeat_ctx


# ------------------------------------------------------------------
# Status Observability
# ------------------------------------------------------------------


@dataclass(frozen=True)
class EscalatedTicketView:
    ticket_id: str
    slug: str
    reason: Optional[str]
    worktree_path: Optional[str]
    updated_at: Optional[str]


@dataclass(frozen=True)
class StatusSnapshot:
    watcher_state: str  # "running" | "draining" | "stopped"
    watcher_pid: Optional[int] = None
    watcher_started_at: Optional[str] = None
    watcher_log_path: Optional[str] = None
    active_locks: list[LockInfo] = field(default_factory=list)
    stale_lock_count: int = 0
    resumable_tickets: list[EscalatedTicketView] = field(default_factory=list)
    escalated_tickets: list[EscalatedTicketView] = field(default_factory=list)


def collect_status(workspace: WorkspaceManager) -> StatusSnapshot:
    """Inspect `.aegis/watcher.pid`, `.aegis/locks/*.lock`, and `.aegis/state.json` read-only."""
    raw_pid = workspace.read_watcher_pid_raw()
    pid_info = workspace.read_watcher_pid()

    watcher_state = "stopped"
    watcher_pid: Optional[int] = None
    watcher_started_at: Optional[str] = None
    watcher_log_path: Optional[str] = None

    if pid_info is not None and workspace.is_pid_alive(pid_info.pid):
        raw_status = raw_pid.get("status") if isinstance(raw_pid, dict) else None
        if pid_info.drain_requested or pid_info.force_abort_requested or raw_status == "draining":
            watcher_state = "draining"
        else:
            watcher_state = "running"
        watcher_pid = pid_info.pid
        watcher_started_at = pid_info.started_at
        watcher_log_path = pid_info.log_path

    active_locks: list[LockInfo] = []
    stale_lock_count = 0
    for _, lock_info in workspace.list_ticket_locks():
        if lock_info is None:
            continue
        if workspace.is_pid_alive(lock_info.pid):
            active_locks.append(lock_info)
        else:
            stale_lock_count += 1

    state = workspace.read_state_readonly()
    resumable: list[EscalatedTicketView] = []
    escalated: list[EscalatedTicketView] = []
    tickets_map = state.get("tickets")
    if isinstance(tickets_map, dict):
        for tid in sorted(tickets_map.keys()):
            entry = tickets_map[tid]
            if isinstance(entry, dict) and entry.get("status") == "escalated":
                view = EscalatedTicketView(
                    ticket_id=str(tid),
                    slug=str(entry.get("slug") or ""),
                    reason=entry.get("escalation_reason"),
                    worktree_path=entry.get("worktree_path"),
                    updated_at=entry.get("updated_at"),
                )
                if view.reason == REASON_ABORTED_BY_USER:
                    resumable.append(view)
                else:
                    escalated.append(view)

    return StatusSnapshot(
        watcher_state=watcher_state,
        watcher_pid=watcher_pid,
        watcher_started_at=watcher_started_at,
        watcher_log_path=watcher_log_path,
        active_locks=active_locks,
        stale_lock_count=stale_lock_count,
        resumable_tickets=resumable,
        escalated_tickets=escalated,
    )


def render_status(snapshot: StatusSnapshot) -> str:
    """Format a `StatusSnapshot` into concise, human-readable output."""
    lines: list[str] = []
    if snapshot.watcher_state == "stopped":
        lines.append("Watcher: stopped")
    else:
        details = [f"PID {snapshot.watcher_pid}"]
        if snapshot.watcher_started_at:
            details.append(f"started {snapshot.watcher_started_at}")
        if snapshot.watcher_log_path:
            details.append(f"log: {snapshot.watcher_log_path}")
        lines.append(f"Watcher: {snapshot.watcher_state} ({', '.join(details)})")

    lines.append(f"Active worktrees ({len(snapshot.active_locks)}):")
    if not snapshot.active_locks:
        lines.append("  (none)")
    else:
        for lock in snapshot.active_locks:
            wt_part = f" worktree={lock.worktree_path}" if lock.worktree_path else ""
            lines.append(
                f"  - {lock.ticket_id} "
                f"[stage={lock.stage} attempt={lock.attempt} pid={lock.pid} "
                f"heartbeat={lock.heartbeat_at}{wt_part}]"
            )

    if snapshot.stale_lock_count > 0:
        lines.append(
            f"Stale dead-PID locks pending recovery: {snapshot.stale_lock_count} "
            "(will recover automatically on next `watch` or `run`)"
        )

    if snapshot.resumable_tickets:
        lines.append(f"Resumable tickets ({len(snapshot.resumable_tickets)}):")
        for res_t in snapshot.resumable_tickets:
            parts = [f"reason={res_t.reason or 'aborted_by_user'}"]
            if res_t.worktree_path:
                parts.append(f"worktree={res_t.worktree_path}")
            if res_t.slug:
                parts.append(f"run=.aegis/runs/{res_t.slug}.json")
            lines.append(f"  - {res_t.ticket_id} [{' '.join(parts)}]")

    lines.append(f"Escalated tickets ({len(snapshot.escalated_tickets)}):")
    if not snapshot.escalated_tickets:
        lines.append("  (none)")
    else:
        for esc in snapshot.escalated_tickets:
            parts = [f"reason={esc.reason or 'unknown'}"]
            if esc.worktree_path:
                parts.append(f"worktree={esc.worktree_path}")
            if esc.slug:
                parts.append(f"run=.aegis/runs/{esc.slug}.json")
            lines.append(f"  - {esc.ticket_id} [{' '.join(parts)}]")

    return "\n".join(lines)


# ------------------------------------------------------------------
# Parallel Wave Dispatch (`aegis-harness run` without `--ticket`)
# ------------------------------------------------------------------


def run_ready_waves(
    *,
    config: HarnessConfig,
    provider: BacklogProvider,
    orchestrator: TicketLifecycleOrchestrator,
    base_ref: str,
    stdout: Optional[TextIO] = None,
    stderr: Optional[TextIO] = None,
) -> int:
    """Drain all unblocked Ready Tickets in parallel waves of up to `max_parallel_worktrees`."""
    any_escalated = False

    def _run_one(ticket: ReadyTicket) -> Optional[RunRecord]:
        try:
            return orchestrator.run_ticket(ticket, base_ref)
        except LockAlreadyHeldError:
            return None

    with ThreadPoolExecutor(
        max_workers=config.max_parallel_worktrees,
        thread_name_prefix="aegis-run-slot",
    ) as executor:
        while True:
            ready = provider.list_ready_tickets(base_ref)
            if not ready:
                break

            futures: dict[Future[Optional[RunRecord]], ReadyTicket] = {
                executor.submit(_run_one, ticket): ticket for ticket in ready
            }
            progressed = False
            for future in as_completed(futures):
                ticket = futures[future]
                try:
                    record = future.result()
                except Exception as exc:
                    progressed = True
                    any_escalated = True
                    msg = f"Unexpected error running ticket {ticket.ticket_id}: {exc}"
                    LOGGER.error(msg)
                    if stderr is not None:
                        print(f"Error: {msg}", file=stderr, flush=True)
                    continue

                if record is None:
                    continue

                progressed = True
                if record.final_status == "escalated":
                    any_escalated = True
                    if stdout is not None:
                        print(
                            f"Ticket {ticket.ticket_id} escalated ({record.escalation_reason}). "
                            f"Run Record: .aegis/runs/{ticket.slug}.json",
                            file=stdout,
                            flush=True,
                        )
                else:
                    if stdout is not None:
                        print(
                            f"Ticket {ticket.ticket_id} approved ({len(record.attempts)} attempt(s)) "
                            f"-> branch {ticket.branch}",
                            file=stdout,
                            flush=True,
                        )

            if not progressed:
                break

    return EXIT_ESCALATED if any_escalated else EXIT_OK


# ------------------------------------------------------------------
# Continuous Watcher (`aegis-harness watch`)
# ------------------------------------------------------------------


def _check_and_claim_watcher_pid(
    workspace: WorkspaceManager,
    *,
    log_path: Optional[str],
    stderr: Optional[TextIO],
) -> Optional[WatcherPidInfo]:
    """Acquire `.aegis/watcher.pid` singleton guard under `.aegis/state.lock`.

    Returns the written `WatcherPidInfo` on success, or `None` if another live watcher exists.
    """
    my_pid = os.getpid()
    with workspace.state_lock():
        existing = workspace.read_watcher_pid()
        if existing is not None:
            if workspace.is_pid_alive(existing.pid):
                msg = (
                    f"Error: watcher is already running (PID {existing.pid}). "
                    "Run 'aegis-harness status' to inspect or 'aegis-harness stop' to stop it."
                )
                if stderr is not None:
                    print(msg, file=stderr, flush=True)
                return None
            # Clean stale dead watcher PID file
            workspace.remove_watcher_pid()
        elif workspace.watcher_pid_path.exists():
            workspace.remove_watcher_pid()

        info = WatcherPidInfo(
            pid=my_pid,
            started_at=utc_now_iso(),
            drain_requested=False,
            force_abort_requested=False,
            log_path=log_path,
        )
        workspace.write_watcher_pid(info, status="running")
        return info


def _release_watcher_pid_if_owned(workspace: WorkspaceManager, owner_pid: int) -> None:
    with workspace.state_lock():
        current = workspace.read_watcher_pid()
        if current is None or current.pid == owner_pid:
            workspace.remove_watcher_pid()


def run_watch(
    *,
    config: HarnessConfig,
    provider: BacklogProvider,
    workspace: WorkspaceManager,
    command_runner: CommandRunner,
    reflect_runner: Optional[ReflectCallback] = None,
    drain_event: Optional[threading.Event] = None,
    abort_event: Optional[threading.Event] = None,
    log_path: Optional[str] = None,
    stdout: Optional[TextIO] = None,
    stderr: Optional[TextIO] = None,
) -> int:
    """Run the continuous polling watcher until drained or force-aborted."""
    resolved_log_path = log_path or os.environ.get("AEGIS_HARNESS_LOG_PATH")
    pid_info = _check_and_claim_watcher_pid(
        workspace,
        log_path=resolved_log_path,
        stderr=stderr,
    )
    if pid_info is None:
        return EXIT_ERROR

    my_pid = pid_info.pid
    drain_ev = drain_event or threading.Event()
    abort_ev = abort_event or threading.Event()
    force_abort_trigger = threading.Event()
    shutdown_monitor = threading.Event()

    # Non-blocking self-pipe for async-signal-safe main-loop wakeups
    wake_r_fd, wake_w_fd = os.pipe()
    os.set_blocking(wake_r_fd, False)
    os.set_blocking(wake_w_fd, False)

    sigusr1_received = False
    term_signal_count = 0
    processed_term_count = 0
    in_draining_mode = False
    in_abort_mode = False

    def _signal_wakeup() -> None:
        try:
            os.write(wake_w_fd, b"\x01")
        except (BlockingIOError, OSError):
            pass

    def _drain_wakeup_pipe() -> None:
        while True:
            try:
                chunk = os.read(wake_r_fd, 4096)
                if not chunk:
                    break
            except (BlockingIOError, OSError):
                break

    def _wait_interruptible(timeout: float) -> None:
        if timeout <= 0:
            return
        try:
            ready_r, _, _ = select.select([wake_r_fd], [], [], timeout)
            if ready_r:
                _drain_wakeup_pipe()
        except (InterruptedError, OSError, ValueError):
            _drain_wakeup_pipe()

    def _log(message: str, *, err_stream: bool = False) -> None:
        target = stderr if err_stream and stderr is not None else stdout
        if target is not None:
            print(f"[{utc_now_iso()}] {message}", file=target, flush=True)

    def _handle_sigusr1(_signum: int, _frame: Any) -> None:
        nonlocal sigusr1_received
        sigusr1_received = True
        _signal_wakeup()

    def _handle_term(_signum: int, _frame: Any) -> None:
        nonlocal term_signal_count
        term_signal_count += 1
        _signal_wakeup()

    def _abort_monitor_loop() -> None:
        while not shutdown_monitor.is_set():
            triggered = (
                sigusr1_received
                or term_signal_count >= 2
                or force_abort_trigger.is_set()
                or abort_ev.is_set()
            )
            if not triggered:
                force_abort_trigger.wait(timeout=0.1)
                triggered = (
                    sigusr1_received
                    or term_signal_count >= 2
                    or force_abort_trigger.is_set()
                    or abort_ev.is_set()
                )
            if shutdown_monitor.is_set():
                return
            if triggered:
                drain_ev.set()
                abort_ev.set()
                _signal_wakeup()
                try:
                    command_runner.terminate_all_active(grace_seconds=5.0)
                except Exception as exc:  # pragma: no cover - defensive
                    LOGGER.warning("terminate_all_active raised error: %s", exc)
                if shutdown_monitor.wait(timeout=0.25):
                    return

    is_main_thread = threading.current_thread() is threading.main_thread()
    prev_sigint: Any = None
    prev_sigterm: Any = None
    prev_sigusr1: Any = None

    if is_main_thread:
        prev_sigint = signal.getsignal(signal.SIGINT)
        prev_sigterm = signal.getsignal(signal.SIGTERM)
        prev_sigusr1 = signal.getsignal(signal.SIGUSR1)
        signal.signal(signal.SIGINT, _handle_term)
        signal.signal(signal.SIGTERM, _handle_term)
        signal.signal(signal.SIGUSR1, _handle_sigusr1)

    abort_monitor_thread = threading.Thread(
        target=_abort_monitor_loop,
        name="aegis-abort-monitor",
        daemon=True,
    )
    abort_monitor_thread.start()

    def _mark_watcher_pid_draining(*, force: bool = False) -> None:
        with workspace.state_lock():
            cur = workspace.read_watcher_pid()
            if cur is not None and cur.pid == my_pid:
                cur.drain_requested = True
                if force:
                    cur.force_abort_requested = True
                workspace.write_watcher_pid(cur, status="draining")

    def _process_signals() -> None:
        nonlocal processed_term_count, in_draining_mode, in_abort_mode

        if sigusr1_received or abort_ev.is_set() or term_signal_count >= 2:
            if not in_abort_mode:
                in_abort_mode = True
                in_draining_mode = True
                drain_ev.set()
                abort_ev.set()
                force_abort_trigger.set()
                _mark_watcher_pid_draining(force=True)
                _log("Forced abort triggered; terminating active child processes...")
            return

        if term_signal_count > processed_term_count:
            processed_term_count = term_signal_count
            with workspace.state_lock():
                cur = workspace.read_watcher_pid()
                force_requested = cur is not None and cur.pid == my_pid and cur.force_abort_requested
            if force_requested:
                in_abort_mode = True
                in_draining_mode = True
                drain_ev.set()
                abort_ev.set()
                force_abort_trigger.set()
                _mark_watcher_pid_draining(force=True)
                _log("Forced abort flag detected; terminating active child processes...")
            elif not in_draining_mode:
                in_draining_mode = True
                drain_ev.set()
                _mark_watcher_pid_draining(force=False)
                _log("Watcher entering draining mode; waiting for active Tickets to finish...")
            return

        if drain_ev.is_set() and not in_draining_mode:
            in_draining_mode = True
            _mark_watcher_pid_draining(force=False)
            _log("Watcher entering draining mode; waiting for active Tickets to finish...")

    try:
        _log(
            f"Watcher started (PID {my_pid}, provider={config.provider}, "
            f"max_parallel={config.max_parallel_worktrees}, poll={config.poll_interval_seconds}s)."
        )
        recover_stale_locks(workspace=workspace, provider=provider, stdout=stdout, stderr=stderr)

        stage_runner = StageRunner(command_runner)
        resolved_reflect_runner: ReflectCallback = (
            reflect_runner
            if reflect_runner is not None
            else ReflectRunner(
                config=config,
                provider=provider,
                workspace=workspace,
                stage_runner=stage_runner,
                abort_event=abort_ev,
            )
        )
        heartbeat_factory = make_heartbeat_factory(workspace, config.heartbeat_interval_seconds)
        orchestrator = TicketLifecycleOrchestrator(
            config=config,
            provider=provider,
            workspace=workspace,
            stage_runner=stage_runner,
            reflect_runner=resolved_reflect_runner,
            abort_event=abort_ev,
            heartbeat_factory=heartbeat_factory,
        )

        active_futures: dict[Future[Optional[RunRecord]], ReadyTicket] = {}
        active_ticket_ids: set[str] = set()
        active_slugs: set[str] = set()
        pending_queue: list[ReadyTicket] = []
        last_base_ref: Optional[str] = None
        next_poll_at = 0.0

        def _run_one(ticket: ReadyTicket, base_ref: str) -> Optional[RunRecord]:
            try:
                return orchestrator.run_ticket(ticket, base_ref)
            except LockAlreadyHeldError:
                return None

        def _dispatch_available(executor: ThreadPoolExecutor) -> None:
            if last_base_ref is None:
                return
            while (
                not drain_ev.is_set()
                and not abort_ev.is_set()
                and len(active_futures) < config.max_parallel_worktrees
                and pending_queue
            ):
                ticket = pending_queue.pop(0)
                if ticket.ticket_id in active_ticket_ids or ticket.slug in active_slugs:
                    continue
                fut = executor.submit(_run_one, ticket, last_base_ref)
                active_futures[fut] = ticket
                active_ticket_ids.add(ticket.ticket_id)
                active_slugs.add(ticket.slug)
                fut.add_done_callback(lambda _f: _signal_wakeup())
                _log(f"Dispatched ticket {ticket.ticket_id} (branch {ticket.branch}).")

        def _reap_completed() -> int:
            completed = [f for f in list(active_futures.keys()) if f.done()]
            for fut in completed:
                ticket = active_futures.pop(fut)
                active_ticket_ids.discard(ticket.ticket_id)
                active_slugs.discard(ticket.slug)
                try:
                    record = fut.result()
                except Exception as exc:
                    _log(f"Error running ticket {ticket.ticket_id}: {exc}", err_stream=True)
                    continue
                if record is None:
                    continue
                if record.final_status == "escalated":
                    _log(
                        f"Ticket {ticket.ticket_id} escalated ({record.escalation_reason}). "
                        f"Run Record: .aegis/runs/{ticket.slug}.json"
                    )
                else:
                    _log(
                        f"Ticket {ticket.ticket_id} approved ({len(record.attempts)} attempt(s)) "
                        f"-> branch {ticket.branch}"
                    )
            return len(completed)

        with ThreadPoolExecutor(
            max_workers=config.max_parallel_worktrees,
            thread_name_prefix="aegis-watch-slot",
        ) as executor:
            while True:
                _process_signals()
                _reap_completed()

                if drain_ev.is_set() or abort_ev.is_set():
                    pending_queue.clear()
                    if not active_futures:
                        break
                    _drain_wakeup_pipe()
                    if not any(f.done() for f in active_futures) and not (
                        term_signal_count > processed_term_count
                        or (sigusr1_received and not in_abort_mode)
                    ):
                        _wait_interruptible(0.2)
                    continue

                # Immediately fill any freed slots from queued Ready Tickets
                _dispatch_available(executor)

                now_mono = time.monotonic()
                if now_mono >= next_poll_at:
                    try:
                        base_ref = workspace.resolve_base_ref(config.base_branch, fetch=True)
                        ready = provider.list_ready_tickets(base_ref)
                    except (HostCommandError, OSError) as exc:
                        _log(
                            f"Warning: transient poll error ({exc}); "
                            f"retrying in {config.poll_interval_seconds}s.",
                            err_stream=True,
                        )
                        next_poll_at = time.monotonic() + float(config.poll_interval_seconds)
                    else:
                        last_base_ref = base_ref
                        pending_queue = [
                            t
                            for t in ready
                            if t.ticket_id not in active_ticket_ids and t.slug not in active_slugs
                        ]
                        next_poll_at = time.monotonic() + float(config.poll_interval_seconds)
                        _process_signals()
                        if not drain_ev.is_set() and not abort_ev.is_set():
                            _dispatch_available(executor)

                # Wait interruptibly until next poll, future completion, or signal
                _drain_wakeup_pipe()
                if (
                    drain_ev.is_set()
                    or abort_ev.is_set()
                    or sigusr1_received
                    or term_signal_count > processed_term_count
                    or any(f.done() for f in active_futures)
                ):
                    continue
                if pending_queue and len(active_futures) < config.max_parallel_worktrees:
                    continue
                remaining = next_poll_at - time.monotonic()
                if remaining > 0:
                    _wait_interruptible(min(remaining, 0.25))

        _log("Watcher exited cleanly.")
        return EXIT_OK
    finally:
        shutdown_monitor.set()
        force_abort_trigger.set()
        abort_monitor_thread.join(timeout=1.0)
        if is_main_thread:
            signal.signal(signal.SIGINT, prev_sigint)
            signal.signal(signal.SIGTERM, prev_sigterm)
            signal.signal(signal.SIGUSR1, prev_sigusr1)
        for fd in (wake_r_fd, wake_w_fd):
            try:
                os.close(fd)
            except OSError:
                pass
        _release_watcher_pid_if_owned(workspace, my_pid)


# ------------------------------------------------------------------
# Detached Watcher Startup (`aegis-harness watch --detach`)
# ------------------------------------------------------------------


def _launcher_script_path() -> Path:
    return Path(__file__).resolve().parent.parent / "aegis-harness"


def start_detached_watcher(
    *,
    workspace: WorkspaceManager,
    startup_timeout_seconds: float = 5.0,
    stdout: Optional[TextIO] = None,
    stderr: Optional[TextIO] = None,
) -> int:
    """Spawn `aegis-harness watch` in a detached POSIX session logging to `.aegis/watcher.log`."""
    with workspace.state_lock():
        existing = workspace.read_watcher_pid()
        if existing is not None:
            if workspace.is_pid_alive(existing.pid):
                if stderr is not None:
                    print(
                        f"Error: watcher is already running (PID {existing.pid}). "
                        "Run 'aegis-harness status' to inspect or 'aegis-harness stop' to stop it.",
                        file=stderr,
                        flush=True,
                    )
                return EXIT_ERROR
            workspace.remove_watcher_pid()
        elif workspace.watcher_pid_path.exists():
            workspace.remove_watcher_pid()

    workspace.ensure_aegis_dirs()
    launcher = _launcher_script_path()
    env = dict(os.environ)
    env["AEGIS_HARNESS_LOG_PATH"] = ".aegis/watcher.log"

    log_fh = open(workspace.watcher_log_path, "a", encoding="utf-8")
    try:
        proc = subprocess.Popen(
            [sys.executable, str(launcher), "watch"],
            cwd=str(workspace.repo_root),
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=log_fh,
            stderr=subprocess.STDOUT,
            start_new_session=True,
            close_fds=True,
        )
    except OSError as exc:
        if stderr is not None:
            print(f"Error: failed to spawn detached watcher: {exc}", file=stderr, flush=True)
        return EXIT_ERROR
    finally:
        log_fh.close()

    deadline = time.monotonic() + max(0.5, float(startup_timeout_seconds))
    while time.monotonic() < deadline:
        rc = proc.poll()
        if rc is not None:
            if stderr is not None:
                print(
                    f"Error: detached watcher exited prematurely (exit code {rc}). "
                    "Inspect .aegis/watcher.log for details.",
                    file=stderr,
                    flush=True,
                )
            return EXIT_ERROR
        info = workspace.read_watcher_pid()
        if info is not None and info.pid == proc.pid:
            if stdout is not None:
                print(
                    f"Watcher started in background (PID {proc.pid}). Log: .aegis/watcher.log",
                    file=stdout,
                    flush=True,
                )
            return EXIT_OK
        time.sleep(0.05)

    if stderr is not None:
        print(
            f"Error: timed out waiting for detached watcher (PID {proc.pid}) to write .aegis/watcher.pid. "
            "Inspect .aegis/watcher.log for details.",
            file=stderr,
            flush=True,
        )
    return EXIT_ERROR


# ------------------------------------------------------------------
# Non-racy `stop [--force]` IPC
# ------------------------------------------------------------------


def stop_watcher(
    workspace: WorkspaceManager,
    *,
    force: bool = False,
    force_wait_seconds: float = 10.0,
    stdout: Optional[TextIO] = None,
    stderr: Optional[TextIO] = None,
) -> int:
    """Signal the active watcher to drain gracefully (`SIGTERM`) or force-abort (`SIGUSR1`)."""
    target_pid: Optional[int] = None

    with workspace.state_lock():
        info = workspace.read_watcher_pid()
        if info is None or not workspace.is_pid_alive(info.pid):
            workspace.remove_watcher_pid()
            if stdout is not None:
                print("Watcher is not running", file=stdout, flush=True)
            return EXIT_OK

        target_pid = info.pid
        if not force:
            info.drain_requested = True
            workspace.write_watcher_pid(info, status="draining")
            try:
                os.kill(target_pid, signal.SIGTERM)
            except ProcessLookupError:
                workspace.remove_watcher_pid()
                if stdout is not None:
                    print("Watcher is not running", file=stdout, flush=True)
                return EXIT_OK
            except PermissionError as exc:
                if stderr is not None:
                    print(f"Error: cannot signal watcher PID {target_pid}: {exc}", file=stderr, flush=True)
                return EXIT_ERROR
            if stdout is not None:
                print(f"Draining watcher (PID {target_pid})...", file=stdout, flush=True)
            return EXIT_OK

        # Force abort: write force_abort_requested=True and send SIGUSR1, then release state_lock!
        info.drain_requested = True
        info.force_abort_requested = True
        workspace.write_watcher_pid(info, status="draining")
        try:
            os.kill(target_pid, signal.SIGUSR1)
        except ProcessLookupError:
            workspace.remove_watcher_pid()
            if stdout is not None:
                print("Watcher is not running", file=stdout, flush=True)
            return EXIT_OK
        except PermissionError as exc:
            if stderr is not None:
                print(f"Error: cannot signal watcher PID {target_pid}: {exc}", file=stderr, flush=True)
            return EXIT_ERROR

    # Wait outside state_lock so watcher can update state.json and remove watcher.pid
    assert target_pid is not None
    deadline = time.monotonic() + max(0.5, float(force_wait_seconds))
    while time.monotonic() < deadline:
        if not workspace.is_pid_alive(target_pid):
            if stdout is not None:
                print(f"Watcher (PID {target_pid}) force-stopped.", file=stdout, flush=True)
            return EXIT_OK
        time.sleep(0.05)

    if stderr is not None:
        print(
            f"Error: watcher (PID {target_pid}) did not exit within {force_wait_seconds:.0f}s.",
            file=stderr,
            flush=True,
        )
    return EXIT_ERROR
