"""CLI parser and programmatic entrypoint for `aegis-harness`."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys
from typing import Optional, Sequence, TextIO

from .config import ConfigError, load_config, run_preflight
from .models import EXIT_ERROR, EXIT_ESCALATED, EXIT_OK
from .orchestrator import ReflectCallback, TicketLifecycleOrchestrator
from .providers import create_provider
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

    watch_p = sub.add_parser("watch", help="Run continuous polling watcher.")
    watch_p.add_argument("--detach", action="store_true", help="Detach watcher into background.")

    stop_p = sub.add_parser("stop", help="Stop an active watcher (graceful drain or --force).")
    stop_p.add_argument("--force", action="store_true", help="Force immediate abort of active runs.")

    sub.add_parser("status", help="Show watcher state, active worktrees, and escalations.")
    return parser


def run_cli(
    argv: Optional[Sequence[str]] = None,
    *,
    repo_root: Optional[Path] = None,
    command_runner: Optional[CommandRunner] = None,
    reflect_runner: Optional[ReflectCallback] = None,
    stdout: Optional[TextIO] = None,
    stderr: Optional[TextIO] = None,
) -> int:
    out = stdout or sys.stdout
    err = stderr or sys.stderr
    parser = build_parser()
    try:
        args = parser.parse_args(list(argv) if argv is not None else None)
    except SystemExit as exc:
        return int(exc.code) if isinstance(exc.code, int) else EXIT_ERROR

    root = (repo_root or Path.cwd()).resolve()
    runner: CommandRunner = command_runner or SubprocessCommandRunner()

    try:
        config = load_config(root)
        workspace = WorkspaceManager(root)
        provider = create_provider(config=config, workspace=workspace, command_runner=runner)
        run_preflight(root, config, provider)
    except (ConfigError, HostCommandError) as exc:
        print(f"Error: {exc}", file=err)
        return EXIT_ERROR

    if args.command != "run":
        print(f"Error: subcommand '{args.command}' is not yet wired (implemented in Ticket #8).", file=err)
        return EXIT_ERROR

    try:
        base_ref = workspace.resolve_base_ref(config.base_branch, fetch=True)
    except HostCommandError as exc:
        print(f"Error resolving base ref '{config.base_branch}': {exc}", file=err)
        return EXIT_ERROR

    stage_runner = StageRunner(runner)
    orchestrator = TicketLifecycleOrchestrator(
        config=config,
        provider=provider,
        workspace=workspace,
        stage_runner=stage_runner,
        reflect_runner=reflect_runner,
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
        print(
            f"Ticket {ticket.ticket_id} escalated ({record.escalation_reason}). "
            f"Run Record: .aegis/runs/{ticket.slug}.json",
            file=out,
        )
        return EXIT_ESCALATED

    # One-shot sequential drain (upgraded to parallel wave runner + crash recovery in Ticket #8)
    any_escalated = False
    while True:
        ready = provider.list_ready_tickets(base_ref)
        if not ready:
            break
        progressed = False
        for ticket in ready:
            try:
                record = orchestrator.run_ticket(ticket, base_ref)
            except LockAlreadyHeldError:
                continue
            progressed = True
            if record.final_status == "escalated":
                any_escalated = True
                print(
                    f"Ticket {ticket.ticket_id} escalated ({record.escalation_reason}).",
                    file=out,
                )
            else:
                print(
                    f"Ticket {ticket.ticket_id} approved -> branch {ticket.branch}",
                    file=out,
                )
        if not progressed:
            break

    return EXIT_ESCALATED if any_escalated else EXIT_OK


def main(argv: Optional[Sequence[str]] = None) -> int:
    return run_cli(argv)
