---
name: harness
description: >-
  Control the local AEGIS Automation Harness (aegis-harness) from chat: start detached polling, run Ready Tickets, check status, or stop/abort. Use when the user invokes /harness.
---

# AEGIS Automation Harness Control

Thin in-chat wrapper around the local `aegis-harness` Python CLI.

**No stateful repository "mode"**: Running the Harness starts a local host process; stopping it exits that process cleanly. All manual AEGIS skills and subagents remain available whenever the Harness is stopped.

## 1. Resolve the Launcher

Before running any subcommand, locate the executable via `run_command`:

```bash
LAUNCHER="$(command -v aegis-harness || true)"
if [ -z "$LAUNCHER" ] && [ -x "./scripts/aegis-harness" ]; then
  LAUNCHER="./scripts/aegis-harness"
fi
```

- If `LAUNCHER` is empty, stop and tell the user that `aegis-harness` was not found on `PATH` or at `./scripts/aegis-harness`, and direct them to install the Harness kit or run `/aegis-setup`.
- For `watch` and `run`, verify `.aegis/harness.json` exists. If missing, stop and direct the user to run `/aegis-setup`.

## 2. Map the Subcommand

Dispatch the exact subcommand requested by the user:

| Invocation | Shell Command | Required Behavior |
| :--- | :--- | :--- |
| `/harness watch` | `"$LAUNCHER" watch --detach` | **Always pass `--detach`** so chat control returns immediately (never run foreground `watch` inside chat). Report the watcher PID and `.aegis/watcher.log` pointer printed by the launcher. |
| `/harness run [--ticket <id>] [--clean-worktree]` | `"$LAUNCHER" run` or `"$LAUNCHER" run --ticket <id> [--clean-worktree]` | Runs a one-shot pass over unblocked Ready Tickets (or a single specified Ticket) and waits for completion. Pass `--clean-worktree` only after the user explicitly chooses automatic cleaning of a reported dirty/conflicting worktree. Report the exit code, ticket outcome summary, and any Run Record paths (`.aegis/runs/<slug>.json`). |
| `/harness status` | `"$LAUNCHER" status` | Displays watcher state (`running`, `draining`, or `stopped`), active worktrees/locks with heartbeats, resumable force-stopped Tickets (`resume`), and escalated Tickets (`escalated`). |
| `/harness stop` | `"$LAUNCHER" stop` | **Graceful drain** (non-blocking): signals `SIGTERM`, stops claiming new Ready Tickets while letting in-flight Tickets finish cleanly, and returns immediately. |
| `/harness stop --force` | `"$LAUNCHER" stop --force` | **Forced abort**: signals `SIGUSR1`, terminates active child `agy` process groups, clears locks, preserves git worktrees, and marks interrupted `Execute`/`Quality` Tickets with the `resume` label (`aborted_by_user`, resumable in-place without escalating PRs already approved and running `Reflect`). |

If the user invokes `/harness` without a subcommand (or with an unrecognized argument), list the four supported commands above and ask which one to run.

## 3. Interpret Exit Codes & Report Outcome

Report the actual command output and exit code concisely:

- **Exit `0`**: Clean success (watcher detached/stopped, status printed, or all processed Ready Tickets approved and ready for human merge / queue empty).
- **Exit `1`**: Configuration, preflight, CLI usage, duplicate active watcher, or `--ticket <id>` not found / failed Ready Ticket gate. Surface the exact error from stderr.
- **Exit `2`**: `run` or `run --ticket` completed with one or more Tickets entering **Escalation** or pausing (`aborted_by_user` / `resume`). Surface every `.aegis/runs/<slug>.json` Run Record path and preserved worktree path (`.aegis/worktrees/<slug>/`) so the developer can inspect and take over. If `worktree_conflict` is reported (dirty escalated worktree or unexpected collision), surface the uncommitted/committed inspection details and ask whether the user wants to investigate manually or re-run with `--clean-worktree`.

Human review and merge remain mandatory for every Ticket PR and `Reflect` Draft PR. For full architecture and state-machine details, see `docs/HARNESS.md`.
