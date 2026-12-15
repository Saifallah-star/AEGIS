"""CLI parser and programmatic entrypoint for `aegis-harness`."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys
from typing import Optional, Sequence, TextIO

from .config import ConfigError, load_config, run_preflight
from .lifecycle import (
    collect_status,
    make_heartbeat_factory,
    recover_stale_locks,
    render_status,
    run_ready_waves,
    run_watch,
    start_detached_watcher,
    stop_watcher,
)
from .models import (
    EXIT_ERROR,
    EXIT_ESCALATED,
    EXIT_OK,
    REASON_ABORTED_BY_USER,
    ReadyTicket,
    WorktreeInspection,
)
from .orchestrator import (
    ConflictDecision,
    ConflictResolver,
    ReflectCallback,
    TicketLifecycleOrchestrator,
)
from .providers import create_provider
from .reflect import ReflectRunner
from .runner import CommandRunner, SubprocessCommandRunner
from .stage_runner import StageRunner
from .workspace import HostCommandError, LockAlreadyHeldError, WorkspaceManager


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="aegis-harness",
        description="AEGIS Automation Harness — local Execute -> Quality -> Reflect dispatcher.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    run_p = sub.add_parser("run", help="Execute Ready Tickets (one-shot pass or single --ticket).")
    run_p.add_argument("--ticket", dest="ticket", default=None, help="Run a single specific Ticket ID.")
    run_p.add_argument(
        "--clean-worktree",
        action="store_true",
        help="Automatically clean any existing conflicting or dirty escalated worktree/branch before running.",
    )

    watch_p = sub.add_parser("watch", help="Run continuous polling watcher.")
    watch_p.add_argument("--detach", action="store_true", help="Detach watcher into background.")

    stop_p = sub.add_parser("stop", help="Stop an active watcher (graceful drain or --force).")
    stop_p.add_argument("--force", action="store_true", help="Force immediate abort of active runs.")

    sub.add_parser("status", help="Show watcher state, active worktrees, and escalations.")
    return parser


def _make_cli_conflict_resolver(
    *,
    clean_worktree: bool,
    stdin: TextIO,
    stdout: TextIO,
    stderr: TextIO,
) -> ConflictResolver:
    def _resolve(ticket: ReadyTicket, inspection: WorktreeInspection) -> ConflictDecision:
        if clean_worktree:
            print(
                f"Cleaning existing worktree/branch for Ticket {ticket.ticket_id} "
                f"(--clean-worktree): {inspection.summary}",
                file=stdout,
                flush=True,
            )
            return "clean"

        if ticket.reentry_mode == "escalated":
            header = (
                f"Ticket {ticket.ticket_id} (escalated) has an existing worktree/branch with changes:"
            )
        else:
            header = (
                f"Warning: unexpected worktree conflict for Ticket {ticket.ticket_id} "
                "(missing 'escalated'/'resume' label; possible data or implementation loss):"
            )

        is_tty = False
        try:
            is_tty = bool(stdin.isatty()) and bool(stdout.isatty())
        except Exception:
            is_tty = False

        if not is_tty:
            print(
                f"{header}\n"
                f"  {inspection.summary}\n"
                f"  Inspect manually, or re-run with: aegis-harness run --ticket {ticket.ticket_id} --clean-worktree",
                file=stderr,
                flush=True,
            )
            return "abort"

        print(
            f"{header}\n"
            f"  {inspection.summary}\n"
            "Choose action:\n"
            "  [m] Manual investigate (leave existing worktree/branch untouched)\n"
            "  [c] Automatically clean existing worktree/branch and start working",
            file=stdout,
            flush=True,
        )
        print("Choice [m/c]: ", end="", file=stdout, flush=True)
        try:
            answer = stdin.readline().strip().lower()
        except OSError:
            return "abort"
        if answer in ("c", "clean"):
            return "clean"
        return "abort"

    return _resolve


def run_cli(
    argv: Optional[Sequence[str]] = None,
    *,
    repo_root: Optional[Path] = None,
    command_runner: Optional[CommandRunner] = None,
    reflect_runner: Optional[ReflectCallback] = None,
    conflict_resolver: Optional[ConflictResolver] = None,
    stdin: Optional[TextIO] = None,
    stdout: Optional[TextIO] = None,
    stderr: Optional[TextIO] = None,
) -> int:
    inp = stdin or sys.stdin
    out = stdout or sys.stdout
    err = stderr or sys.stderr
    parser = build_parser()
    try:
        args = parser.parse_args(list(argv) if argv is not None else None)
    except SystemExit as exc:
        return int(exc.code) if isinstance(exc.code, int) else EXIT_ERROR

    root = (repo_root or Path.cwd()).resolve()
    workspace = WorkspaceManager(root)

    if args.command == "status":
        snapshot = collect_status(workspace)
        print(render_status(snapshot), file=out, flush=True)
        return EXIT_OK

    if args.command == "stop":
        return stop_watcher(workspace, force=bool(args.force), stdout=out, stderr=err)

    runner: CommandRunner = command_runner or SubprocessCommandRunner()

    try:
        config = load_config(root)
        provider = create_provider(config=config, workspace=workspace, command_runner=runner)
        run_preflight(root, config, provider)
    except (ConfigError, HostCommandError) as exc:
        print(f"Error: {exc}", file=err)
        return EXIT_ERROR

    if args.command == "watch":
        if args.detach:
            return start_detached_watcher(workspace=workspace, stdout=out, stderr=err)
        return run_watch(
            config=config,
            provider=provider,
            workspace=workspace,
            command_runner=runner,
            reflect_runner=reflect_runner,
            stdout=out,
            stderr=err,
        )

    if args.command != "run":
        print(f"Error: subcommand '{args.command}' is not yet wired.", file=err)
        return EXIT_ERROR

    recover_stale_locks(workspace=workspace, provider=provider, stdout=out, stderr=err)

    try:
        base_ref = workspace.resolve_base_ref(config.base_branch, fetch=True)
    except HostCommandError as exc:
        print(f"Error resolving base ref '{config.base_branch}': {exc}", file=err)
        return EXIT_ERROR

    stage_runner = StageRunner(runner)
    resolved_reflect_runner: ReflectCallback = (
        reflect_runner
        if reflect_runner is not None
        else ReflectRunner(
            config=config,
            provider=provider,
            workspace=workspace,
            stage_runner=stage_runner,
        )
    )
    resolved_conflict_resolver = (
        conflict_resolver
        if conflict_resolver is not None
        else _make_cli_conflict_resolver(
            clean_worktree=bool(getattr(args, "clean_worktree", False)),
            stdin=inp,
            stdout=out,
            stderr=err,
        )
    )
    heartbeat_factory = make_heartbeat_factory(workspace, config.heartbeat_interval_seconds)
    orchestrator = TicketLifecycleOrchestrator(
        config=config,
        provider=provider,
        workspace=workspace,
        stage_runner=stage_runner,
        reflect_runner=resolved_reflect_runner,
        heartbeat_factory=heartbeat_factory,
        conflict_resolver=resolved_conflict_resolver,
    )

    if args.ticket is not None:
        ready = provider.list_ready_tickets(base_ref, ticket_id=args.ticket)
        if not ready:
            print(
                f"Error: ticket '{args.ticket}' was not found or failed the Ready Ticket gate.",
                file=err,
            )
            return EXIT_ERROR
        ticket = ready[0]
        try:
            record = orchestrator.run_ticket(ticket, base_ref)
        except LockAlreadyHeldError as exc:
            print(f"Error: {exc}", file=err)
            return EXIT_ERROR

        if record.final_status == "ready_for_human_merge":
            print(
                f"Ticket {ticket.ticket_id} approved ({len(record.attempts)} attempt(s)) -> branch {ticket.branch}",
                file=out,
            )
            return EXIT_OK
        if record.escalation_reason == REASON_ABORTED_BY_USER:
            print(
                f"Ticket {ticket.ticket_id} paused ({record.escalation_reason}; resumable). "
                f"Run Record: .aegis/runs/{ticket.slug}.json",
                file=out,
            )
            return EXIT_ESCALATED
        print(
            f"Ticket {ticket.ticket_id} escalated ({record.escalation_reason}). "
            f"Run Record: .aegis/runs/{ticket.slug}.json",
            file=out,
        )
        return EXIT_ESCALATED

    return run_ready_waves(
        config=config,
        provider=provider,
        orchestrator=orchestrator,
        base_ref=base_ref,
        stdout=out,
        stderr=err,
    )


def main(argv: Optional[Sequence[str]] = None) -> int:
    return run_cli(argv)
