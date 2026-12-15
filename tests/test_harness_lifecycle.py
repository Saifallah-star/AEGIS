"""End-to-end lifecycle tests for AEGIS Automation Harness (Ticket #8).

Covers startup crash recovery (stale_lock_crash & post-APPROVE Reflect recovery),
background heartbeats, `status`, parallel `run` waves (N=2), single-watcher PID
guard, transient poll outage retries, and real subprocess `watch --detach` +
`stop` (graceful drain) / `stop --force` (SIGUSR1 -> aborted_by_user).
"""

from __future__ import annotations

import io
import json
import os
from pathlib import Path
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
from unittest import mock
import unittest

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from aegis_harness.cli import run_cli  # noqa: E402
from aegis_harness.models import (  # noqa: E402
    CommandResult,
    EXIT_ERROR,
    EXIT_ESCALATED,
    EXIT_OK,
    LockInfo,
    REASON_ABORTED_BY_USER,
    REASON_STALE_LOCK_CRASH,
    ReflectRecord,
    RunRecord,
    WatcherPidInfo,
    utc_now_iso,
)
from aegis_harness.workspace import WorkspaceManager  # noqa: E402

from tests.harness_test_helpers import (  # noqa: E402
    ScriptedCommandRunner,
    TempHarnessRepo,
    extract_prompt_from_argv,
    extract_schema_stage_from_argv,
    make_agy_success_stdout,
    run_git,
)


def _reflect_noop_result() -> CommandResult:
    return CommandResult(
        returncode=0,
        stdout=make_agy_success_stdout(
            {
                "changes_proposed": False,
                "commit_message": None,
                "files_changed": [],
                "summary": "no changes proposed",
            }
        ),
        stderr="",
    )


def _find_dead_pid() -> int:
    """Return a PID guaranteed not to exist on this system."""
    candidate = 4_000_000
    while True:
        try:
            os.kill(candidate, 0)
            candidate += 1
        except ProcessLookupError:
            return candidate
        except PermissionError:
            candidate += 1


class TestStartupCrashRecovery(unittest.TestCase):
    """Startup dead-PID crash recovery under `.aegis/state.lock`."""

    def setUp(self) -> None:
        self.repo = TempHarnessRepo(with_origin=False)
        self.repo.write_config({"max_parallel_worktrees": 2, "heartbeat_interval_seconds": 1})
        self.repo.write_file("docs/spec.md", "# Spec\n", commit=True)

    def tearDown(self) -> None:
        self.repo.cleanup()

    def test_run_recovers_dead_pid_lock_as_stale_lock_crash_once_preserving_worktree(self) -> None:
        ws = WorkspaceManager(self.repo.repo_root)
        slug = "alpha--01-crashed"
        ticket_id = "alpha/01-crashed"
        branch = f"aegis/{slug}"
        wt_path = ws.create_worktree(slug, branch, "main")
        (wt_path / "partial.txt").write_text("in-progress work\n", encoding="utf-8")

        dead_pid = _find_dead_pid()
        now = utc_now_iso()
        ws.acquire_ticket_lock(
            LockInfo(
                pid=dead_pid,
                ticket_id=ticket_id,
                slug=slug,
                stage="execute",
                attempt=1,
                started_at=now,
                heartbeat_at=now,
                worktree_path=f".aegis/worktrees/{slug}",
                branch=branch,
            )
        )
        ws.write_run_record(
            RunRecord(
                ticket_id=ticket_id,
                slug=slug,
                provider="local_markdown",
                spec="docs/spec.md",
                branch=branch,
                final_status="in_progress",
                started_at=now,
            )
        )
        ws.upsert_ticket_state(ticket_id, slug=slug, status="in_progress", branch=branch)

        # Invoke `run` (no ready tickets, so only startup crash recovery runs)
        runner = ScriptedCommandRunner()
        out = io.StringIO()
        err = io.StringIO()
        code = run_cli(
            ["run"],
            repo_root=self.repo.repo_root,
            command_runner=runner,
            stdout=out,
            stderr=err,
        )
        self.assertEqual(code, EXIT_OK, err.getvalue())

        # Stale lock deleted, worktree preserved with partial edits intact
        self.assertFalse(ws.lock_path(slug).exists())
        self.assertTrue(wt_path.is_dir())
        self.assertEqual((wt_path / "partial.txt").read_text(encoding="utf-8"), "in-progress work\n")

        # Run Record & state.json updated to escalated / stale_lock_crash
        rec = self.repo.read_run_record(slug)
        self.assertEqual(rec["final_status"], "escalated")
        self.assertEqual(rec["escalation_reason"], REASON_STALE_LOCK_CRASH)
        self.assertEqual(rec["preserved_worktree"], f".aegis/worktrees/{slug}")
        self.assertIsNotNone(rec["finished_at"])

        state = self.repo.read_state()
        entry = state["tickets"][ticket_id]
        self.assertEqual(entry["status"], "escalated")
        self.assertEqual(entry["escalation_reason"], REASON_STALE_LOCK_CRASH)
        self.assertEqual(entry["worktree_path"], f".aegis/worktrees/{slug}")

    def test_concurrent_startup_crash_recovery_escalates_exactly_once(self) -> None:
        from aegis_harness.config import load_config
        from aegis_harness.lifecycle import recover_stale_locks
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider

        ws = WorkspaceManager(self.repo.repo_root)
        slug = "beta--01-race"
        ticket_id = "beta/01-race"
        branch = f"aegis/{slug}"
        ws.create_worktree(slug, branch, "main")

        dead_pid = _find_dead_pid()
        now = utc_now_iso()
        ws.acquire_ticket_lock(
            LockInfo(
                pid=dead_pid,
                ticket_id=ticket_id,
                slug=slug,
                stage="quality",
                attempt=1,
                started_at=now,
                heartbeat_at=now,
                worktree_path=f".aegis/worktrees/{slug}",
                branch=branch,
            )
        )

        config = load_config(self.repo.repo_root)
        base_provider = LocalMarkdownProvider(config=config, workspace=ws)

        escalate_calls: list[str] = []
        calls_lock = threading.Lock()
        barrier = threading.Barrier(2)

        class CountingProvider(LocalMarkdownProvider):
            def escalate_ticket(self, ticket, reason, run_record_path, worktree_path, pr_ref, latest_review_path):
                time.sleep(0.1)
                with calls_lock:
                    escalate_calls.append(f"{ticket.ticket_id}:{reason}")
                super().escalate_ticket(
                    ticket, reason, run_record_path, worktree_path, pr_ref, latest_review_path
                )

        provider_a = CountingProvider(config=config, workspace=ws)
        provider_b = CountingProvider(config=config, workspace=ws)
        results: list[int] = []

        def _worker(prov: CountingProvider) -> None:
            barrier.wait()
            recovered = recover_stale_locks(workspace=ws, provider=prov)
            with calls_lock:
                results.append(len(recovered))

        t1 = threading.Thread(target=_worker, args=(provider_a,))
        t2 = threading.Thread(target=_worker, args=(provider_b,))
        t1.start()
        t2.start()
        t1.join(timeout=5.0)
        t2.join(timeout=5.0)

        self.assertEqual(len(escalate_calls), 1)
        self.assertEqual(escalate_calls[0], f"{ticket_id}:{REASON_STALE_LOCK_CRASH}")
        self.assertEqual(sorted(results), [0, 1])
        self.assertFalse(ws.lock_path(slug).exists())
        _ = base_provider

    def test_post_approve_reflect_dead_pid_recovery_keeps_ready_for_human_merge(self) -> None:
        ws = WorkspaceManager(self.repo.repo_root)
        slug = "gamma--01-reflect-crash"
        ticket_id = "gamma/01-reflect-crash"
        ticket_branch = f"aegis/{slug}"
        ticket_wt = ws.create_worktree(slug, ticket_branch, "main")
        (ticket_wt / "approved.txt").write_text("approved change\n", encoding="utf-8")
        ticket_head_sha = ws.stage_and_commit(ticket_wt, "feat: approved work")

        reflect_slug = f"reflect-{slug}"
        reflect_branch = f"aegis/reflect-{slug}-20261214-090000"
        reflect_wt = ws.create_worktree(reflect_slug, reflect_branch, "main")

        dead_pid = _find_dead_pid()
        now = utc_now_iso()
        ws.acquire_ticket_lock(
            LockInfo(
                pid=dead_pid,
                ticket_id=ticket_id,
                slug=slug,
                stage="reflect",
                attempt=1,
                started_at=now,
                heartbeat_at=now,
                worktree_path=f".aegis/worktrees/{slug}",
                branch=ticket_branch,
                reflect_worktree_path=f".aegis/worktrees/{reflect_slug}",
                reflect_branch=reflect_branch,
            )
        )
        ws.write_run_record(
            RunRecord(
                ticket_id=ticket_id,
                slug=slug,
                provider="local_markdown",
                spec="docs/spec.md",
                branch=ticket_branch,
                final_status="ready_for_human_merge",
                started_at=now,
                reflect=ReflectRecord(status="pending"),
            )
        )
        ws.upsert_ticket_state(
            ticket_id,
            slug=slug,
            status="ready_for_human_merge",
            branch=ticket_branch,
            head_sha=ticket_head_sha,
        )

        runner = ScriptedCommandRunner()
        out = io.StringIO()
        err = io.StringIO()
        code = run_cli(
            ["run"],
            repo_root=self.repo.repo_root,
            command_runner=runner,
            stdout=out,
            stderr=err,
        )
        self.assertEqual(code, EXIT_OK, err.getvalue())

        # Lock deleted, temporary reflect worktree & branch cleaned up
        self.assertFalse(ws.lock_path(slug).exists())
        self.assertFalse(reflect_wt.exists())
        self.assertNotIn(reflect_branch, self.repo.list_branches())

        # Run Record & state.json MUST remain ready_for_human_merge (NOT escalated!)
        rec = self.repo.read_run_record(slug)
        self.assertEqual(rec["final_status"], "ready_for_human_merge")
        self.assertIsNone(rec["escalation_reason"])
        self.assertEqual(rec["reflect"]["status"], "warning")
        self.assertEqual(rec["reflect"]["error"], "watcher_crashed_during_reflect")

        state = self.repo.read_state()
        self.assertEqual(state["tickets"][ticket_id]["status"], "ready_for_human_merge")

    def test_post_escalation_reflect_dead_pid_recovery_preserves_original_reason(self) -> None:
        from aegis_harness.config import load_config
        from aegis_harness.lifecycle import recover_stale_locks
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider

        ws = WorkspaceManager(self.repo.repo_root)
        cfg = load_config(self.repo.repo_root)
        base_provider = LocalMarkdownProvider(config=cfg, workspace=ws)

        slug = "gamma--02-escalated-reflect-crash"
        ticket_id = "gamma/02-escalated-reflect-crash"
        ticket_branch = f"aegis/{slug}"
        ticket_wt = ws.create_worktree(slug, ticket_branch, "main")
        (ticket_wt / "partial.txt").write_text("partial work\n", encoding="utf-8")

        reflect_slug = f"reflect-{slug}"
        reflect_branch = f"aegis/reflect-{slug}-20261214-091500"
        reflect_wt = ws.create_worktree(reflect_slug, reflect_branch, "main")

        dead_pid = _find_dead_pid()
        now = utc_now_iso()
        ws.acquire_ticket_lock(
            LockInfo(
                pid=dead_pid,
                ticket_id=ticket_id,
                slug=slug,
                stage="reflect",
                attempt=3,
                started_at=now,
                heartbeat_at=now,
                worktree_path=f".aegis/worktrees/{slug}",
                branch=ticket_branch,
                reflect_worktree_path=f".aegis/worktrees/{reflect_slug}",
                reflect_branch=reflect_branch,
            )
        )
        ws.write_run_record(
            RunRecord(
                ticket_id=ticket_id,
                slug=slug,
                provider="local_markdown",
                spec="docs/spec.md",
                branch=ticket_branch,
                final_status="escalated",
                escalation_reason="retry_budget_exhausted",
                preserved_worktree=f".aegis/worktrees/{slug}",
                started_at=now,
                reflect=ReflectRecord(status="pending"),
            )
        )
        ws.upsert_ticket_state(
            ticket_id,
            slug=slug,
            status="escalated",
            branch=ticket_branch,
            worktree_path=f".aegis/worktrees/{slug}",
            escalation_reason="retry_budget_exhausted",
        )

        escalate_calls: list[str] = []

        class _CountingProvider(LocalMarkdownProvider):
            def escalate_ticket(self, *args: Any, **kwargs: Any) -> None:
                escalate_calls.append(kwargs.get("reason") or (args[1] if len(args) > 1 else ""))
                super().escalate_ticket(*args, **kwargs)

        counting_provider = _CountingProvider(config=cfg, workspace=ws)
        results = recover_stale_locks(workspace=ws, provider=counting_provider)

        self.assertEqual(len(results), 1)
        self.assertEqual(results[0].action, "reflect_crash_warning")
        # Must NOT call provider.escalate_ticket a second time
        self.assertEqual(escalate_calls, [])
        # Lock and reflect artifacts cleaned up; preserved ticket worktree untouched
        self.assertFalse(ws.lock_path(slug).exists())
        self.assertFalse(reflect_wt.exists())
        self.assertNotIn(reflect_branch, self.repo.list_branches())
        self.assertTrue(ticket_wt.exists())
        # Original escalation_reason preserved; reflect warning recorded
        rec = self.repo.read_run_record(slug)
        self.assertEqual(rec["final_status"], "escalated")
        self.assertEqual(rec["escalation_reason"], "retry_budget_exhausted")
        self.assertEqual(rec["reflect"]["status"], "warning")
        self.assertEqual(rec["reflect"]["error"], "watcher_crashed_during_reflect")
        state = self.repo.read_state()
        self.assertEqual(state["tickets"][ticket_id]["escalation_reason"], "retry_budget_exhausted")
        _ = base_provider

    def test_live_pid_lock_is_not_touched_by_crash_recovery(self) -> None:
        ws = WorkspaceManager(self.repo.repo_root)
        slug = "delta--01-alive"
        now = utc_now_iso()
        ws.acquire_ticket_lock(
            LockInfo(
                pid=os.getpid(),
                ticket_id="delta/01-alive",
                slug=slug,
                stage="execute",
                attempt=1,
                started_at=now,
                heartbeat_at=now,
                worktree_path=f".aegis/worktrees/{slug}",
                branch=f"aegis/{slug}",
            )
        )

        runner = ScriptedCommandRunner()
        code = run_cli(
            ["run"],
            repo_root=self.repo.repo_root,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(code, EXIT_OK)
        self.assertTrue(ws.lock_path(slug).exists())


class TestHeartbeatAndStatus(unittest.TestCase):
    """Background heartbeat updater and `aegis-harness status` observability."""

    def setUp(self) -> None:
        self.repo = TempHarnessRepo(with_origin=False)
        self.repo.write_config({"max_parallel_worktrees": 2, "heartbeat_interval_seconds": 1})
        self.repo.write_file("docs/spec.md", "# Spec\n", commit=True)

    def tearDown(self) -> None:
        self.repo.cleanup()

    def test_heartbeat_updates_lockfile_and_status_reports_active_worktree(self) -> None:
        self.repo.add_local_ticket(
            "hb",
            "01-slow.md",
            title="Slow Ticket",
            spec="docs/spec.md",
        )
        ws = WorkspaceManager(self.repo.repo_root)
        slug = "hb--01-slow"
        observed: dict[str, str] = {}

        def _handler(argv, cwd, timeout):
            stage = extract_schema_stage_from_argv(argv)
            if stage == "execute":
                initial_lock = ws.read_ticket_lock(slug)
                assert initial_lock is not None
                observed["initial_hb"] = initial_lock.heartbeat_at
                # Sleep > 1s so heartbeat_interval_seconds=1 refreshes heartbeat_at
                time.sleep(1.35)
                refreshed_lock = ws.read_ticket_lock(slug)
                assert refreshed_lock is not None
                observed["refreshed_hb"] = refreshed_lock.heartbeat_at

                status_out = io.StringIO()
                status_code = run_cli(
                    ["status"],
                    repo_root=self.repo.repo_root,
                    stdout=status_out,
                    stderr=io.StringIO(),
                )
                observed["status_code"] = str(status_code)
                observed["status_text"] = status_out.getvalue()

                (cwd / "slow_feature.py").write_text("VALUE = 1\n", encoding="utf-8")
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "status": "completed",
                            "commit_message": "feat: slow feature",
                            "tests_command": "python3 -m unittest",
                            "tests_passed": True,
                            "summary": "Implemented slow feature.",
                        }
                    ),
                    stderr="",
                )
            if stage == "quality":
                review_rel = "docs/reviews/2026-12-14_hb--01-slow_attempt-1_review.md"
                review_file = cwd / review_rel
                review_file.parent.mkdir(parents=True, exist_ok=True)
                review_file.write_text("# Review\nLooks good.\n", encoding="utf-8")
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "verdict": "APPROVE",
                            "review_path": review_rel,
                            "blocking_count": 0,
                            "summary": "Approved.",
                        }
                    ),
                    stderr="",
                )
            if stage == "reflect":
                return _reflect_noop_result()
            raise AssertionError(f"Unexpected stage {stage}")

        runner = ScriptedCommandRunner(fallback=_handler)
        code = run_cli(
            ["run", "--ticket", "hb/01-slow"],
            repo_root=self.repo.repo_root,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(code, EXIT_OK)
        self.assertNotEqual(observed["initial_hb"], observed["refreshed_hb"])
        self.assertEqual(observed["status_code"], str(EXIT_OK))
        self.assertIn("Watcher: stopped", observed["status_text"])
        self.assertIn("hb/01-slow", observed["status_text"])
        self.assertIn("stage=execute", observed["status_text"])
        self.assertIn("attempt=1", observed["status_text"])
        self.assertIn(observed["refreshed_hb"], observed["status_text"])
        # Lock must remain removed (not resurrected by heartbeat thread)
        time.sleep(0.15)
        self.assertFalse(ws.lock_path(slug).exists())

    def test_status_reports_running_draining_stopped_and_escalated_without_config(self) -> None:
        ws = WorkspaceManager(self.repo.repo_root)
        # Delete config to prove status does not require preflight or config
        (self.repo.repo_root / ".aegis" / "harness.json").unlink()

        # 1. Stopped + escalated ticket
        ws.upsert_ticket_state(
            "ops/01-esc",
            slug="ops--01-esc",
            status="escalated",
            worktree_path=".aegis/worktrees/ops--01-esc",
            escalation_reason="stage_timeout",
        )
        out1 = io.StringIO()
        code1 = run_cli(["status"], repo_root=self.repo.repo_root, stdout=out1, stderr=io.StringIO())
        self.assertEqual(code1, EXIT_OK)
        self.assertIn("Watcher: stopped", out1.getvalue())
        self.assertIn("ops/01-esc", out1.getvalue())
        self.assertIn("stage_timeout", out1.getvalue())

        # 2. Running watcher
        ws.write_watcher_pid(
            WatcherPidInfo(
                pid=os.getpid(),
                started_at=utc_now_iso(),
                drain_requested=False,
                force_abort_requested=False,
                log_path=".aegis/watcher.log",
            )
        )
        out2 = io.StringIO()
        code2 = run_cli(["status"], repo_root=self.repo.repo_root, stdout=out2, stderr=io.StringIO())
        self.assertEqual(code2, EXIT_OK)
        self.assertIn("Watcher: running", out2.getvalue())
        self.assertIn(str(os.getpid()), out2.getvalue())

        # 3. Draining watcher
        ws.write_watcher_pid(
            WatcherPidInfo(
                pid=os.getpid(),
                started_at=utc_now_iso(),
                drain_requested=True,
                force_abort_requested=False,
                log_path=".aegis/watcher.log",
            ),
            status="draining",
        )
        out3 = io.StringIO()
        code3 = run_cli(["status"], repo_root=self.repo.repo_root, stdout=out3, stderr=io.StringIO())
        self.assertEqual(code3, EXIT_OK)
        self.assertIn("Watcher: draining", out3.getvalue())


class TestParallelRunWaves(unittest.TestCase):
    """Parallel `run` wave dispatch (`max_parallel_worktrees`), lock coexistence, and state integrity."""

    def test_parallel_run_waves_two_worktrees_concurrent_state_and_readonly_scratch(self) -> None:
        repo = TempHarnessRepo(with_origin=True)
        self.addCleanup(repo.cleanup)
        repo.write_config({"max_parallel_worktrees": 2, "heartbeat_interval_seconds": 5})
        repo.write_file("docs/spec.md", "# Parallel Spec\n", commit=True)

        ticket_files = [
            repo.add_local_ticket("par", "01-one.md", title="Ticket One", spec="docs/spec.md"),
            repo.add_local_ticket("par", "02-two.md", title="Ticket Two", spec="docs/spec.md"),
            repo.add_local_ticket("par", "03-three.md", title="Ticket Three", spec="docs/spec.md"),
        ]
        scratch_before = {p: p.read_bytes() for p in ticket_files}

        # Barrier(2) proves tickets 01 and 02 genuinely execute concurrently in parallel slots
        barrier = threading.Barrier(2, timeout=3.0)
        concurrency_lock = threading.Lock()
        active_count = 0
        max_observed_active = 0

        def _handler(argv, cwd, timeout):
            nonlocal active_count, max_observed_active
            stage = extract_schema_stage_from_argv(argv)
            slug = cwd.name
            if stage == "execute":
                with concurrency_lock:
                    active_count += 1
                    max_observed_active = max(max_observed_active, active_count)
                try:
                    if slug in ("par--01-one", "par--02-two"):
                        barrier.wait()
                    (cwd / f"{slug}.txt").write_text(f"implemented {slug}\n", encoding="utf-8")
                finally:
                    with concurrency_lock:
                        active_count -= 1
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "status": "completed",
                            "commit_message": f"feat: {slug}",
                            "tests_command": "python3 -m unittest",
                            "tests_passed": True,
                            "summary": f"Implemented {slug}.",
                        }
                    ),
                    stderr="",
                )
            if stage == "quality":
                review_rel = f"docs/reviews/2026-12-14_{slug}_attempt-1_review.md"
                review_file = cwd / review_rel
                review_file.parent.mkdir(parents=True, exist_ok=True)
                review_file.write_text(f"# Review {slug}\nAll checks passed.\n", encoding="utf-8")
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "verdict": "APPROVE",
                            "review_path": review_rel,
                            "blocking_count": 0,
                            "summary": f"Approved {slug}.",
                        }
                    ),
                    stderr="",
                )
            if stage == "reflect":
                return _reflect_noop_result()
            raise AssertionError(f"Unexpected stage: {stage}")

        runner = ScriptedCommandRunner(fallback=_handler)
        out = io.StringIO()
        err = io.StringIO()
        code = run_cli(
            ["run"],
            repo_root=repo.repo_root,
            command_runner=runner,
            stdout=out,
            stderr=err,
        )
        self.assertEqual(code, EXIT_OK, err.getvalue())
        self.assertEqual(max_observed_active, 2)

        # Verify zero lost updates in .aegis/state.json and valid branches/commits
        state = repo.read_state()
        branches = repo.list_branches()
        for tid, slug in [
            ("par/01-one", "par--01-one"),
            ("par/02-two", "par--02-two"),
            ("par/03-three", "par--03-three"),
        ]:
            entry = state["tickets"][tid]
            self.assertEqual(entry["status"], "ready_for_human_merge")
            self.assertEqual(entry["branch"], f"aegis/{slug}")
            self.assertIsNotNone(entry["head_sha"])
            self.assertIn(f"aegis/{slug}", branches)
            subjects = repo.git_log_subjects(f"aegis/{slug}")
            self.assertTrue(any(f"feat: {slug}" in s for s in subjects))

        # Verify .scratch/ files remained byte-for-byte untouched
        for path, original_bytes in scratch_before.items():
            self.assertEqual(path.read_bytes(), original_bytes)

    def test_parallel_run_skips_held_lock_and_exits_2_when_any_ticket_escalates(self) -> None:
        repo = TempHarnessRepo(with_origin=False)
        self.addCleanup(repo.cleanup)
        repo.write_config({"max_parallel_worktrees": 2, "heartbeat_interval_seconds": 5})
        repo.write_file("docs/spec.md", "# Spec\n", commit=True)

        repo.add_local_ticket("coex", "01-held.md", title="Already Held", spec="docs/spec.md")
        repo.add_local_ticket("coex", "02-pass.md", title="Will Pass", spec="docs/spec.md")
        repo.add_local_ticket("coex", "03-fail.md", title="Will Fail", spec="docs/spec.md")

        ws = WorkspaceManager(repo.repo_root)
        now = utc_now_iso()
        ws.acquire_ticket_lock(
            LockInfo(
                pid=os.getpid(),
                ticket_id="coex/01-held",
                slug="coex--01-held",
                stage="execute",
                attempt=1,
                started_at=now,
                heartbeat_at=now,
                worktree_path=".aegis/worktrees/coex--01-held",
                branch="aegis/coex--01-held",
            )
        )

        def _handler(argv, cwd, timeout):
            stage = extract_schema_stage_from_argv(argv)
            slug = cwd.name
            if stage == "execute":
                if slug == "coex--03-fail":
                    return CommandResult(
                        returncode=0,
                        stdout=make_agy_success_stdout(
                            {
                                "status": "blocked",
                                "commit_message": None,
                                "tests_command": None,
                                "tests_passed": False,
                                "summary": "Blocked by missing requirement.",
                            }
                        ),
                        stderr="",
                    )
                (cwd / f"{slug}.txt").write_text("ok\n", encoding="utf-8")
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "status": "completed",
                            "commit_message": f"feat: {slug}",
                            "tests_command": "python3 -m unittest",
                            "tests_passed": True,
                            "summary": "Done.",
                        }
                    ),
                    stderr="",
                )
            if stage == "quality":
                review_rel = f"docs/reviews/2026-12-14_{slug}_attempt-1_review.md"
                review_file = cwd / review_rel
                review_file.parent.mkdir(parents=True, exist_ok=True)
                review_file.write_text("# Review\nOK\n", encoding="utf-8")
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "verdict": "APPROVE",
                            "review_path": review_rel,
                            "blocking_count": 0,
                            "summary": "OK",
                        }
                    ),
                    stderr="",
                )
            if stage == "reflect":
                return _reflect_noop_result()
            raise AssertionError(f"Unexpected stage: {stage}")

        runner = ScriptedCommandRunner(fallback=_handler)
        code = run_cli(
            ["run"],
            repo_root=repo.repo_root,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(code, EXIT_ESCALATED)
        # Held lock untouched
        self.assertTrue(ws.lock_path("coex--01-held").exists())
        state = repo.read_state()
        self.assertNotIn("coex/01-held", state["tickets"])
        self.assertEqual(state["tickets"]["coex/02-pass"]["status"], "ready_for_human_merge")
        self.assertEqual(state["tickets"]["coex/03-fail"]["status"], "escalated")
        self.assertEqual(state["tickets"]["coex/03-fail"]["escalation_reason"], "execute_failed")


class TestWatchGuardAndPollRetry(unittest.TestCase):
    """Single-watcher PID guard, stale PID cleanup, and transient poll outage retry."""

    def setUp(self) -> None:
        self.repo = TempHarnessRepo(with_origin=False)
        self.repo.write_config(
            {
                "max_parallel_worktrees": 2,
                "poll_interval_seconds": 1,
                "heartbeat_interval_seconds": 5,
            }
        )
        self.repo.write_file("docs/spec.md", "# Watch Spec\n", commit=True)

    def tearDown(self) -> None:
        self.repo.cleanup()

    def test_watch_refuses_duplicate_watcher_when_pid_alive(self) -> None:
        ws = WorkspaceManager(self.repo.repo_root)
        ws.write_watcher_pid(
            WatcherPidInfo(
                pid=os.getpid(),
                started_at=utc_now_iso(),
                log_path=".aegis/watcher.log",
            )
        )
        out = io.StringIO()
        err = io.StringIO()
        code = run_cli(
            ["watch"],
            repo_root=self.repo.repo_root,
            command_runner=ScriptedCommandRunner(),
            stdout=out,
            stderr=err,
        )
        self.assertEqual(code, EXIT_ERROR)
        self.assertIn("status", err.getvalue())
        self.assertIn("stop", err.getvalue())
        # Must NOT delete the live watcher's PID file
        info = ws.read_watcher_pid()
        self.assertIsNotNone(info)
        self.assertEqual(info.pid, os.getpid())

    def test_watch_cleans_stale_dead_watcher_pid_recovers_locks_and_drains(self) -> None:
        from aegis_harness.config import load_config
        from aegis_harness.lifecycle import run_watch
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider

        ws = WorkspaceManager(self.repo.repo_root)
        dead_pid = _find_dead_pid()
        ws.write_watcher_pid(WatcherPidInfo(pid=dead_pid, started_at=utc_now_iso()))

        # Also leave a stale ticket lock to confirm watch runs startup crash recovery
        stale_slug = "wk--01-crashed"
        ws.create_worktree(stale_slug, f"aegis/{stale_slug}", "main")
        ws.acquire_ticket_lock(
            LockInfo(
                pid=dead_pid,
                ticket_id="wk/01-crashed",
                slug=stale_slug,
                stage="execute",
                attempt=1,
                started_at=utc_now_iso(),
                heartbeat_at=utc_now_iso(),
                worktree_path=f".aegis/worktrees/{stale_slug}",
                branch=f"aegis/{stale_slug}",
            )
        )

        self.repo.add_local_ticket("wk", "02-fresh.md", title="Fresh Ticket", spec="docs/spec.md")
        drain_event = threading.Event()

        def _handler(argv, cwd, timeout):
            stage = extract_schema_stage_from_argv(argv)
            if stage == "execute":
                (cwd / "fresh.txt").write_text("fresh\n", encoding="utf-8")
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "status": "completed",
                            "commit_message": "feat: fresh",
                            "tests_command": "python3 -m unittest",
                            "tests_passed": True,
                            "summary": "Done.",
                        }
                    ),
                    stderr="",
                )
            if stage == "quality":
                review_rel = "docs/reviews/2026-12-14_wk--02-fresh_attempt-1_review.md"
                review_file = cwd / review_rel
                review_file.parent.mkdir(parents=True, exist_ok=True)
                review_file.write_text("# Review\nOK\n", encoding="utf-8")
                drain_event.set()
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "verdict": "APPROVE",
                            "review_path": review_rel,
                            "blocking_count": 0,
                            "summary": "Approved.",
                        }
                    ),
                    stderr="",
                )
            if stage == "reflect":
                return _reflect_noop_result()
            raise AssertionError(stage)

        config = load_config(self.repo.repo_root)
        provider = LocalMarkdownProvider(config=config, workspace=ws)
        out = io.StringIO()
        err = io.StringIO()
        code = run_watch(
            config=config,
            provider=provider,
            workspace=ws,
            command_runner=ScriptedCommandRunner(fallback=_handler),
            drain_event=drain_event,
            stdout=out,
            stderr=err,
        )
        self.assertEqual(code, EXIT_OK, err.getvalue())
        self.assertFalse(ws.watcher_pid_path.exists())
        self.assertFalse(ws.lock_path(stale_slug).exists())

        state = self.repo.read_state()
        self.assertEqual(state["tickets"]["wk/01-crashed"]["status"], "escalated")
        self.assertEqual(state["tickets"]["wk/01-crashed"]["escalation_reason"], REASON_STALE_LOCK_CRASH)
        self.assertEqual(state["tickets"]["wk/02-fresh"]["status"], "ready_for_human_merge")

    def test_watch_retries_cleanly_after_transient_poll_outage(self) -> None:
        from aegis_harness.config import load_config
        from aegis_harness.lifecycle import run_watch
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider
        from aegis_harness.workspace import HostCommandError

        self.repo.add_local_ticket("net", "01-retry.md", title="After Outage", spec="docs/spec.md")
        ws = WorkspaceManager(self.repo.repo_root)
        config = load_config(self.repo.repo_root)
        drain_event = threading.Event()
        poll_attempts = 0

        class FlakyProvider(LocalMarkdownProvider):
            def list_ready_tickets(self, base_ref: str, ticket_id=None):
                nonlocal poll_attempts
                poll_attempts += 1
                if poll_attempts == 1:
                    raise HostCommandError("transient gh/git outage on poll 1")
                return super().list_ready_tickets(base_ref, ticket_id=ticket_id)

        def _handler(argv, cwd, timeout):
            stage = extract_schema_stage_from_argv(argv)
            if stage == "execute":
                (cwd / "recovered.txt").write_text("ok\n", encoding="utf-8")
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "status": "completed",
                            "commit_message": "feat: after outage",
                            "tests_command": "python3 -m unittest",
                            "tests_passed": True,
                            "summary": "Done.",
                        }
                    ),
                    stderr="",
                )
            if stage == "quality":
                review_rel = "docs/reviews/2026-12-14_net--01-retry_attempt-1_review.md"
                review_file = cwd / review_rel
                review_file.parent.mkdir(parents=True, exist_ok=True)
                review_file.write_text("# Review\nOK\n", encoding="utf-8")
                drain_event.set()
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "verdict": "APPROVE",
                            "review_path": review_rel,
                            "blocking_count": 0,
                            "summary": "OK",
                        }
                    ),
                    stderr="",
                )
            if stage == "reflect":
                return _reflect_noop_result()
            raise AssertionError(stage)

        out = io.StringIO()
        err = io.StringIO()
        code = run_watch(
            config=config,
            provider=FlakyProvider(config=config, workspace=ws),
            workspace=ws,
            command_runner=ScriptedCommandRunner(fallback=_handler),
            drain_event=drain_event,
            stdout=out,
            stderr=err,
        )
        self.assertEqual(code, EXIT_OK)
        self.assertGreaterEqual(poll_attempts, 2)
        combined_logs = out.getvalue() + err.getvalue()
        self.assertIn("transient gh/git outage on poll 1", combined_logs)
        state = self.repo.read_state()
        self.assertEqual(state["tickets"]["net/01-retry"]["status"], "ready_for_human_merge")
        self.assertFalse(ws.watcher_pid_path.exists())


def _write_executable_script(path: Path, content: str) -> Path:
    path.write_text(content, encoding="utf-8")
    mode = path.stat().st_mode
    path.chmod(mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return path


def _wait_until(predicate, *, timeout: float = 10.0, interval: float = 0.05) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(interval)
    return False


class TestRealSubprocessWatchAndStopIPC(unittest.TestCase):
    """Real OS subprocess tests for `watch --detach`, `stop`, `stop --force`, and Reflect abort."""

    LAUNCHER = REPO_ROOT / "scripts" / "aegis-harness"

    def setUp(self) -> None:
        self.repo = TempHarnessRepo(with_origin=False)
        self.repo.write_config(
            {
                "max_parallel_worktrees": 1,
                "poll_interval_seconds": 1,
                "heartbeat_interval_seconds": 1,
            }
        )
        self.repo.write_file("docs/spec.md", "# IPC Spec\n", commit=True)
        self.fake_bin = Path(tempfile.mkdtemp(prefix="aegis-fake-agy-"))
        self._spawned_watcher_pids: list[int] = []

    def tearDown(self) -> None:
        # Defensive cleanup in case a test fails while a detached watcher is still alive
        ws = WorkspaceManager(self.repo.repo_root)
        info = ws.read_watcher_pid()
        if info is not None:
            self._spawned_watcher_pids.append(info.pid)
        for pid in set(self._spawned_watcher_pids):
            if WorkspaceManager.is_pid_alive(pid):
                try:
                    os.kill(pid, signal.SIGKILL)
                except OSError:
                    pass
        import shutil

        shutil.rmtree(self.fake_bin, ignore_errors=True)
        self.repo.cleanup()

    def _run_launcher(self, *args: str, env_extra: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
        env = dict(os.environ)
        env["PATH"] = f"{self.fake_bin}{os.pathsep}{env.get('PATH', '')}"
        if env_extra:
            env.update(env_extra)
        return subprocess.run(
            [sys.executable, str(self.LAUNCHER), *args],
            cwd=str(self.repo.repo_root),
            env=env,
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )

    def test_stop_and_stop_force_idempotent_when_stopped_and_clean_stale_pid(self) -> None:
        ws = WorkspaceManager(self.repo.repo_root)
        ws.write_watcher_pid(WatcherPidInfo(pid=_find_dead_pid(), started_at=utc_now_iso()))

        out1 = io.StringIO()
        code1 = run_cli(["stop"], repo_root=self.repo.repo_root, stdout=out1, stderr=io.StringIO())
        self.assertEqual(code1, EXIT_OK)
        self.assertIn("Watcher is not running", out1.getvalue())
        self.assertFalse(ws.watcher_pid_path.exists())

        ws.write_watcher_pid(WatcherPidInfo(pid=_find_dead_pid(), started_at=utc_now_iso()))
        out2 = io.StringIO()
        code2 = run_cli(
            ["stop", "--force"],
            repo_root=self.repo.repo_root,
            stdout=out2,
            stderr=io.StringIO(),
        )
        self.assertEqual(code2, EXIT_OK)
        self.assertIn("Watcher is not running", out2.getvalue())
        self.assertFalse(ws.watcher_pid_path.exists())

    def test_real_subprocess_watch_detach_and_graceful_stop_drain(self) -> None:
        self.repo.add_local_ticket("sub", "01-inflight.md", title="Inflight Ticket", spec="docs/spec.md")
        self.repo.add_local_ticket("sub", "02-queued.md", title="Queued Ticket", spec="docs/spec.md")

        started_flag = self.fake_bin / "started.flag"
        release_flag = self.fake_bin / "release.flag"

        fake_agy_code = f"""#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys
import time
import uuid

argv = sys.argv[1:]
schema_name = ""
for i, arg in enumerate(argv):
    if arg == "--json-schema" and i + 1 < len(argv):
        schema_name = Path(argv[i + 1]).name

cwd = Path.cwd()
slug = cwd.name

if "execute" in schema_name:
    Path({str(started_flag)!r}).write_text(slug, encoding="utf-8")
    deadline = time.monotonic() + 10.0
    while not Path({str(release_flag)!r}).exists() and time.monotonic() < deadline:
        time.sleep(0.05)
    (cwd / "delivered.py").write_text("OK = True\\n", encoding="utf-8")
    payload = {{
        "status": "completed",
        "commit_message": f"feat: {{slug}}",
        "tests_command": "python3 -m unittest",
        "tests_passed": True,
        "summary": "Delivered cleanly.",
    }}
elif "reflect" in schema_name:
    payload = {{
        "changes_proposed": False,
        "commit_message": None,
        "files_changed": [],
        "summary": "no changes proposed",
    }}
else:
    review_rel = f"docs/reviews/2026-12-14_{{slug}}_attempt-1_review.md"
    review_path = cwd / review_rel
    review_path.parent.mkdir(parents=True, exist_ok=True)
    review_path.write_text("# Review\\nAll checks passed.\\n", encoding="utf-8")
    payload = {{
        "verdict": "APPROVE",
        "review_path": review_rel,
        "blocking_count": 0,
        "summary": "Approved.",
    }}

envelope = {{
    "conversation_id": f"conv-{{uuid.uuid4()}}",
    "status": "SUCCESS",
    "response": json.dumps(payload),
    "duration_seconds": 0.5,
    "num_turns": 1,
    "structured_output": payload,
    "usage": {{"input_tokens": 100, "output_tokens": 50, "thinking_tokens": 0, "cache_read_tokens": 0, "total_tokens": 150}},
}}
print(json.dumps(envelope))
"""
        _write_executable_script(self.fake_bin / "agy", fake_agy_code)

        # 1. Start detached watcher
        start_res = self._run_launcher("watch", "--detach")
        self.assertEqual(start_res.returncode, EXIT_OK, start_res.stderr + start_res.stdout)
        self.assertIn(".aegis/watcher.log", start_res.stdout)

        ws = WorkspaceManager(self.repo.repo_root)
        pid_info = ws.read_watcher_pid()
        self.assertIsNotNone(pid_info)
        watcher_pid = pid_info.pid
        self._spawned_watcher_pids.append(watcher_pid)
        self.assertTrue(ws.is_pid_alive(watcher_pid))

        # 2. Duplicate detached watcher must be refused with exit 1
        dup_res = self._run_launcher("watch", "--detach")
        self.assertEqual(dup_res.returncode, EXIT_ERROR)
        self.assertIn("stop", dup_res.stderr)

        # 3. Wait until Ticket 1 is actively executing
        self.assertTrue(_wait_until(started_flag.exists, timeout=8.0))
        self.assertEqual(started_flag.read_text(encoding="utf-8"), "sub--01-inflight")

        # 4. Status shows running + active worktree
        st_running = self._run_launcher("status")
        self.assertEqual(st_running.returncode, EXIT_OK)
        self.assertIn("Watcher: running", st_running.stdout)
        self.assertIn("sub/01-inflight", st_running.stdout)

        # 5. `stop` returns IMMEDIATELY (non-blocking) with exit 0 and sets drain_requested=True
        t0 = time.monotonic()
        stop_res = self._run_launcher("stop")
        stop_elapsed = time.monotonic() - t0
        self.assertEqual(stop_res.returncode, EXIT_OK, stop_res.stderr)
        self.assertIn(f"Draining watcher (PID {watcher_pid})", stop_res.stdout)
        self.assertLess(stop_elapsed, 2.0)

        pid_after_stop = ws.read_watcher_pid()
        self.assertIsNotNone(pid_after_stop)
        self.assertTrue(pid_after_stop.drain_requested)

        st_draining = self._run_launcher("status")
        self.assertEqual(st_draining.returncode, EXIT_OK)
        self.assertIn("Watcher: draining", st_draining.stdout)

        # 6. Release in-flight Ticket 1 and verify watcher finishes Ticket 1, skips Ticket 2, and exits cleanly
        release_flag.write_text("go", encoding="utf-8")
        self.assertTrue(
            _wait_until(lambda: not ws.is_pid_alive(watcher_pid), timeout=8.0),
            "Watcher did not exit after draining in-flight Ticket",
        )
        self.assertFalse(ws.watcher_pid_path.exists())
        self.assertTrue(ws.watcher_log_path.is_file())

        state = self.repo.read_state()
        self.assertEqual(state["tickets"]["sub/01-inflight"]["status"], "ready_for_human_merge")
        self.assertNotIn("sub/02-queued", state["tickets"])

    def test_real_subprocess_watch_detach_and_stop_force_sigusr1_kills_child_group(self) -> None:
        self.repo.add_local_ticket("abort", "01-hang.md", title="Hanging Ticket", spec="docs/spec.md")

        started_flag = self.fake_bin / "hang_started.json"
        fake_agy_code = f"""#!/usr/bin/env python3
import json
import os
from pathlib import Path
import subprocess
import time

child = subprocess.Popen(["sleep", "60"])
Path({str(started_flag)!r}).write_text(
    json.dumps({{"agy_pid": os.getpid(), "child_pid": child.pid}}),
    encoding="utf-8",
)
child.wait()
"""
        _write_executable_script(self.fake_bin / "agy", fake_agy_code)

        start_res = self._run_launcher("watch", "--detach")
        self.assertEqual(start_res.returncode, EXIT_OK, start_res.stderr + start_res.stdout)

        ws = WorkspaceManager(self.repo.repo_root)
        pid_info = ws.read_watcher_pid()
        self.assertIsNotNone(pid_info)
        watcher_pid = pid_info.pid
        self._spawned_watcher_pids.append(watcher_pid)

        self.assertTrue(_wait_until(started_flag.exists, timeout=8.0))
        pids = json.loads(started_flag.read_text(encoding="utf-8"))
        agy_pid = int(pids["agy_pid"])
        child_pid = int(pids["child_pid"])
        self.assertTrue(ws.is_pid_alive(agy_pid))
        self.assertTrue(ws.is_pid_alive(child_pid))

        # Force stop via SIGUSR1
        force_res = self._run_launcher("stop", "--force")
        self.assertEqual(force_res.returncode, EXIT_OK, force_res.stderr + force_res.stdout)

        self.assertFalse(ws.is_pid_alive(watcher_pid))
        self.assertTrue(_wait_until(lambda: not ws.is_pid_alive(agy_pid), timeout=3.0))
        self.assertTrue(_wait_until(lambda: not ws.is_pid_alive(child_pid), timeout=3.0))
        self.assertFalse(ws.watcher_pid_path.exists())
        self.assertFalse(ws.lock_path("abort--01-hang").exists())

        # Worktree preserved, Run Record & state.json escalated with aborted_by_user
        wt_path = self.repo.repo_root / ".aegis" / "worktrees" / "abort--01-hang"
        self.assertTrue(wt_path.is_dir())

        rec = self.repo.read_run_record("abort--01-hang")
        self.assertEqual(rec["final_status"], "escalated")
        self.assertEqual(rec["escalation_reason"], REASON_ABORTED_BY_USER)
        self.assertEqual(rec["preserved_worktree"], ".aegis/worktrees/abort--01-hang")
        self.assertEqual(rec["reflect"]["status"], "skipped")

        state = self.repo.read_state()
        self.assertEqual(state["tickets"]["abort/01-hang"]["status"], "escalated")
        self.assertEqual(state["tickets"]["abort/01-hang"]["escalation_reason"], REASON_ABORTED_BY_USER)

    def test_forced_abort_during_post_approve_reflect_preserves_ready_for_human_merge(self) -> None:
        from aegis_harness.config import load_config
        from aegis_harness.orchestrator import TicketLifecycleOrchestrator
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider
        from aegis_harness.stage_runner import StageRunner

        self.repo.add_local_ticket("refab", "01-ok.md", title="Approved Before Abort", spec="docs/spec.md")
        ws = WorkspaceManager(self.repo.repo_root)
        config = load_config(self.repo.repo_root)
        provider = LocalMarkdownProvider(config=config, workspace=ws)
        abort_ev = threading.Event()
        reflect_branch = "aegis/reflect-refab--01-ok-20261214-100000"
        reflect_wt_holder: list[Path] = []

        def _handler(argv, cwd, timeout):
            stage = extract_schema_stage_from_argv(argv)
            if stage == "execute":
                (cwd / "ok.py").write_text("X = 1\n", encoding="utf-8")
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "status": "completed",
                            "commit_message": "feat: ok",
                            "tests_command": "python3 -m unittest",
                            "tests_passed": True,
                            "summary": "Done.",
                        }
                    ),
                    stderr="",
                )
            if stage == "quality":
                review_rel = "docs/reviews/2026-12-14_refab--01-ok_attempt-1_review.md"
                review_file = cwd / review_rel
                review_file.parent.mkdir(parents=True, exist_ok=True)
                review_file.write_text("# Review\nOK\n", encoding="utf-8")
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "verdict": "APPROVE",
                            "review_path": review_rel,
                            "blocking_count": 0,
                            "summary": "Approved.",
                        }
                    ),
                    stderr="",
                )
            if stage == "reflect":
                return _reflect_noop_result()
            raise AssertionError(stage)

        def _aborted_reflect(ticket, record, run_record_path, base_ref, worktree_path, review_paths):
            rwt = ws.create_worktree(f"reflect-{ticket.slug}", reflect_branch, base_ref)
            reflect_wt_holder.append(rwt)
            ws.update_ticket_lock(
                ticket.slug,
                reflect_worktree_path=f".aegis/worktrees/reflect-{ticket.slug}",
                reflect_branch=reflect_branch,
            )
            # Simulate forced abort arriving mid-Reflect
            abort_ev.set()
            return ReflectRecord(status="warning", error="child_killed")

        orchestrator = TicketLifecycleOrchestrator(
            config=config,
            provider=provider,
            workspace=ws,
            stage_runner=StageRunner(ScriptedCommandRunner(fallback=_handler)),
            reflect_runner=_aborted_reflect,
            abort_event=abort_ev,
        )
        base_ref = ws.resolve_base_ref("main", fetch=False)
        ready = provider.list_ready_tickets(base_ref)
        self.assertEqual(len(ready), 1)
        record = orchestrator.run_ticket(ready[0], base_ref)

        self.assertEqual(record.final_status, "ready_for_human_merge")
        self.assertIsNone(record.escalation_reason)
        self.assertEqual(record.reflect.status, "warning")
        self.assertEqual(record.reflect.error, REASON_ABORTED_BY_USER)
        self.assertFalse(ws.lock_path("refab--01-ok").exists())
        self.assertEqual(len(reflect_wt_holder), 1)
        self.assertFalse(reflect_wt_holder[0].exists())
        self.assertNotIn(reflect_branch, self.repo.list_branches())

        state = self.repo.read_state()
        self.assertEqual(state["tickets"]["refab/01-ok"]["status"], "ready_for_human_merge")

    def test_real_subprocess_second_sigterm_escalates_drain_to_forced_abort(self) -> None:
        self.repo.add_local_ticket("sig2", "01-slow.md", title="Slow For 2nd SIGTERM", spec="docs/spec.md")
        started_flag = self.fake_bin / "sig2_started.flag"
        fake_agy_code = f"""#!/usr/bin/env python3
from pathlib import Path
import time

Path({str(started_flag)!r}).write_text("started", encoding="utf-8")
time.sleep(60)
"""
        _write_executable_script(self.fake_bin / "agy", fake_agy_code)

        start_res = self._run_launcher("watch", "--detach")
        self.assertEqual(start_res.returncode, EXIT_OK, start_res.stderr + start_res.stdout)

        ws = WorkspaceManager(self.repo.repo_root)
        pid_info = ws.read_watcher_pid()
        self.assertIsNotNone(pid_info)
        watcher_pid = pid_info.pid
        self._spawned_watcher_pids.append(watcher_pid)

        self.assertTrue(_wait_until(started_flag.exists, timeout=8.0))

        # 1st SIGTERM -> draining (watcher stays alive waiting for slow Execute)
        os.kill(watcher_pid, signal.SIGTERM)
        self.assertTrue(
            _wait_until(
                lambda: (ws.read_watcher_pid() is not None and ws.read_watcher_pid().drain_requested),
                timeout=5.0,
            )
        )
        self.assertTrue(ws.is_pid_alive(watcher_pid))

        # 2nd SIGTERM -> immediate forced abort
        os.kill(watcher_pid, signal.SIGTERM)
        self.assertTrue(
            _wait_until(lambda: not ws.is_pid_alive(watcher_pid), timeout=8.0),
            "Watcher did not force-abort on 2nd SIGTERM",
        )
        self.assertFalse(ws.watcher_pid_path.exists())
        self.assertFalse(ws.lock_path("sig2--01-slow").exists())

        rec = self.repo.read_run_record("sig2--01-slow")
        self.assertEqual(rec["final_status"], "escalated")
        self.assertEqual(rec["escalation_reason"], REASON_ABORTED_BY_USER)
        self.assertTrue((self.repo.repo_root / ".aegis" / "worktrees" / "sig2--01-slow").is_dir())

    def test_terminate_all_active_escalates_sigterm_ignoring_child_to_sigkill(self) -> None:
        from aegis_harness.runner import SubprocessCommandRunner

        started_flag = self.fake_bin / "trap_started.flag"
        trap_script = _write_executable_script(
            self.fake_bin / "trap_sigterm",
            f"""#!/usr/bin/env python3
from pathlib import Path
import signal
import time

signal.signal(signal.SIGTERM, signal.SIG_IGN)
Path({str(started_flag)!r}).write_text("ready", encoding="utf-8")
time.sleep(60)
""",
        )
        runner = SubprocessCommandRunner()
        result_box: list[CommandResult] = []

        def _run_slow() -> None:
            result_box.append(runner.run([str(trap_script)], timeout=30.0))

        t = threading.Thread(target=_run_slow)
        t.start()
        self.assertTrue(_wait_until(started_flag.exists, timeout=5.0))

        t0 = time.monotonic()
        runner.terminate_all_active(grace_seconds=0.3)
        t.join(timeout=3.0)
        elapsed = time.monotonic() - t0

        self.assertFalse(t.is_alive())
        self.assertEqual(len(result_box), 1)
        self.assertEqual(result_box[0].returncode, -signal.SIGKILL)
        self.assertLess(elapsed, 2.5)

    def test_terminate_all_active_tracks_per_pgid_grace_idempotently(self) -> None:
        from aegis_harness.runner import SubprocessCommandRunner

        started_flag = self.fake_bin / "grace_started.flag"
        sigterm_count_file = self.fake_bin / "sigterm_count.txt"
        grace_script = _write_executable_script(
            self.fake_bin / "grace_sigterm",
            f"""#!/usr/bin/env python3
from pathlib import Path
import signal
import sys
import time

count = 0
got_term = False

def _on_term(_signum, _frame):
    global count, got_term
    count += 1
    Path({str(sigterm_count_file)!r}).write_text(str(count), encoding="utf-8")
    got_term = True

signal.signal(signal.SIGTERM, _on_term)
Path({str(started_flag)!r}).write_text("ready", encoding="utf-8")
while not got_term:
    time.sleep(0.02)
# Take 0.45s to perform graceful cleanup before exiting 0
time.sleep(0.45)
sys.exit(0)
""",
        )
        runner = SubprocessCommandRunner()
        result_box: list[CommandResult] = []

        t_child = threading.Thread(
            target=lambda: result_box.append(runner.run([str(grace_script)], timeout=30.0))
        )
        t_child.start()
        self.assertTrue(_wait_until(started_flag.exists, timeout=5.0))

        # First caller establishes 1.2s grace period; second concurrent caller passes 0.1s
        # Per-pgid tracking must preserve the full 1.2s grace period and avoid premature SIGKILL
        t1 = threading.Thread(target=lambda: runner.terminate_all_active(grace_seconds=1.2))
        t1.start()
        self.assertTrue(_wait_until(sigterm_count_file.exists, timeout=3.0))
        t2 = threading.Thread(target=lambda: runner.terminate_all_active(grace_seconds=0.1))
        t2.start()

        t1.join(timeout=4.0)
        t2.join(timeout=4.0)
        t_child.join(timeout=4.0)

        self.assertFalse(t_child.is_alive())
        self.assertEqual(len(result_box), 1)
        # Child finished graceful cleanup cleanly (exit 0) instead of being prematurely SIGKILLed
        self.assertEqual(result_box[0].returncode, 0)
        self.assertEqual(sigterm_count_file.read_text(encoding="utf-8").strip(), "1")

    def test_real_subprocess_watch_stop_force_honors_grace_period_beyond_half_second(self) -> None:
        self.repo.add_local_ticket(
            "gracew",
            "01-graceful.md",
            title="Graceful Abort Child",
            spec="docs/spec.md",
        )
        started_flag = self.fake_bin / "gracew_started.flag"
        graceful_done_flag = self.fake_bin / "gracew_done.flag"

        # Fake agy that needs 1.0s after SIGTERM to finish cleanup (must survive > 0.5s, < 5.0s)
        _write_executable_script(
            self.fake_bin / "agy",
            f"""#!/usr/bin/env python3
from pathlib import Path
import signal
import sys
import time

got_term = False

def _on_term(_signum, _frame):
    global got_term
    got_term = True

signal.signal(signal.SIGTERM, _on_term)
Path({str(started_flag)!r}).write_text("started", encoding="utf-8")
while not got_term:
    time.sleep(0.02)
time.sleep(1.0)
Path({str(graceful_done_flag)!r}).write_text("cleaned_up", encoding="utf-8")
sys.exit(0)
""",
        )

        start_proc = self._run_launcher("watch", "--detach")
        self.assertEqual(start_proc.returncode, 0, start_proc.stderr)
        ws = WorkspaceManager(self.repo.repo_root)
        pid_info = ws.read_watcher_pid()
        assert pid_info is not None
        self._spawned_watcher_pids.append(pid_info.pid)

        self.assertTrue(_wait_until(started_flag.exists, timeout=6.0))

        stop_proc = self._run_launcher("stop", "--force")
        self.assertEqual(stop_proc.returncode, 0, stop_proc.stderr)
        self.assertTrue(
            _wait_until(lambda: not ws.is_pid_alive(pid_info.pid), timeout=8.0),
            "Watcher did not exit after stop --force",
        )
        # Child must have been allowed its 1.0s cleanup window (not killed at 0.5s!)
        self.assertTrue(
            graceful_done_flag.exists(),
            "Child was prematurely SIGKILLed before completing 1.0s SIGTERM cleanup",
        )
        rec = self.repo.read_run_record("gracew--01-graceful")
        self.assertEqual(rec["final_status"], "escalated")
        self.assertEqual(rec["escalation_reason"], REASON_ABORTED_BY_USER)

    def test_watch_signal_handlers_are_async_signal_safe_and_close_self_pipe(self) -> None:
        import ast
        from aegis_harness.config import load_config
        from aegis_harness.lifecycle import run_watch
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider

        # 1. Static check: _handle_sigusr1 and _handle_term must NEVER call .set() (threading.Event)
        lifecycle_src = (REPO_ROOT / "scripts" / "aegis_harness" / "lifecycle.py").read_text(
            encoding="utf-8"
        )
        tree = ast.parse(lifecycle_src)
        handlers_found = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.FunctionDef) and node.name in ("_handle_sigusr1", "_handle_term"):
                handlers_found.add(node.name)
                for sub in ast.walk(node):
                    if isinstance(sub, ast.Call) and isinstance(sub.func, ast.Attribute):
                        self.assertNotEqual(
                            sub.func.attr,
                            "set",
                            f"Signal handler {node.name} must not call non-reentrant .set()",
                        )
        self.assertEqual(handlers_found, {"_handle_sigusr1", "_handle_term"})

        # 2. Behavioral check: main-thread run_watch wakes immediately on SIGTERM & closes pipe FDs
        ws = WorkspaceManager(self.repo.repo_root)
        cfg = load_config(self.repo.repo_root)
        provider = LocalMarkdownProvider(config=cfg, workspace=ws)
        runner = ScriptedCommandRunner()

        open_fds_before = len(os.listdir("/proc/self/fd")) if Path("/proc/self/fd").is_dir() else None

        def _send_term_soon() -> None:
            _wait_until(lambda: ws.read_watcher_pid() is not None, timeout=3.0, interval=0.02)
            time.sleep(0.05)
            os.kill(os.getpid(), signal.SIGTERM)

        sender = threading.Thread(target=_send_term_soon, daemon=True)
        sender.start()
        code = run_watch(
            config=cfg,
            provider=provider,
            workspace=ws,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        sender.join(timeout=3.0)
        self.assertEqual(code, EXIT_OK)
        if open_fds_before is not None:
            open_fds_after = len(os.listdir("/proc/self/fd"))
            self.assertLessEqual(open_fds_after, open_fds_before)

    def test_is_pid_alive_permission_error_is_alive_and_lookup_error_is_dead(self) -> None:
        with mock.patch("os.kill", side_effect=PermissionError("operation not permitted")):
            self.assertTrue(WorkspaceManager.is_pid_alive(12345))
        with mock.patch("os.kill", side_effect=ProcessLookupError("no such process")):
            self.assertFalse(WorkspaceManager.is_pid_alive(12345))

    def test_watch_dispatches_queued_ticket_immediately_when_slot_frees(self) -> None:
        from aegis_harness.config import load_config
        from aegis_harness.lifecycle import run_watch
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider

        # Long poll_interval_seconds=30 proves slot 3 starts immediately from queue, not on next poll
        self.repo.write_config(
            {
                "max_parallel_worktrees": 2,
                "poll_interval_seconds": 30,
                "heartbeat_interval_seconds": 5,
            }
        )
        self.repo.add_local_ticket("q", "01-a.md", title="A", spec="docs/spec.md")
        self.repo.add_local_ticket("q", "02-b.md", title="B", spec="docs/spec.md")
        self.repo.add_local_ticket("q", "03-c.md", title="C", spec="docs/spec.md")

        ws = WorkspaceManager(self.repo.repo_root)
        config = load_config(self.repo.repo_root)
        provider = LocalMarkdownProvider(config=config, workspace=ws)
        drain_ev = threading.Event()
        approved_lock = threading.Lock()
        approved_count = 0

        def _handler(argv, cwd, timeout):
            nonlocal approved_count
            stage = extract_schema_stage_from_argv(argv)
            slug = cwd.name
            if stage == "execute":
                (cwd / f"{slug}.txt").write_text("ok\n", encoding="utf-8")
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "status": "completed",
                            "commit_message": f"feat: {slug}",
                            "tests_command": "python3 -m unittest",
                            "tests_passed": True,
                            "summary": "Done.",
                        }
                    ),
                    stderr="",
                )
            if stage == "quality":
                review_rel = f"docs/reviews/2026-12-14_{slug}_attempt-1_review.md"
                review_file = cwd / review_rel
                review_file.parent.mkdir(parents=True, exist_ok=True)
                review_file.write_text("# Review\nOK\n", encoding="utf-8")
                with approved_lock:
                    approved_count += 1
                    if approved_count == 3:
                        drain_ev.set()
                return CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "verdict": "APPROVE",
                            "review_path": review_rel,
                            "blocking_count": 0,
                            "summary": "Approved.",
                        }
                    ),
                    stderr="",
                )
            if stage == "reflect":
                return _reflect_noop_result()
            raise AssertionError(stage)

        t0 = time.monotonic()
        code = run_watch(
            config=config,
            provider=provider,
            workspace=ws,
            command_runner=ScriptedCommandRunner(fallback=_handler),
            drain_event=drain_ev,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        elapsed = time.monotonic() - t0
        self.assertEqual(code, EXIT_OK)
        self.assertLess(elapsed, 5.0)
        state = self.repo.read_state()
        for tid in ("q/01-a", "q/02-b", "q/03-c"):
            self.assertEqual(state["tickets"][tid]["status"], "ready_for_human_merge")


if __name__ == "__main__":
    unittest.main()
