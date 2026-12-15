# 0001: Local Dispatcher and Worktree Runtime for the Harness

## Status
accepted

## Context
AEGIS needs an automated harness to chain `Execute`, `Quality`, and `Reflect` stages without manual skill invocation. The runtime could live in CI (e.g., GitHub Actions), run locally via a dispatcher and hooks, or split across both.

## Decision
The **Harness** runs as a **portable repo template kit** (installed alongside `.agents/` via `/aegis-setup`), implemented in **Python 3 stdlib** as an explicit local CLI (`aegis-harness`) with a thin in-chat `/harness` skill wrapper:

- **No stateful repo "mode"**: Manual `.agents/skills/` and `.agents/agents/` remain fully available whenever the Harness is not running.
- **CLI & In-Chat Surface**:
  - `aegis-harness watch [--detach]` — foreground polling loop in bash (or `--detach` when triggered via `/harness watch` inside `agy`, logging to `.aegis/watcher.log` with PID in `.aegis/watcher.pid`).
  - `aegis-harness run [--ticket <id>]` — one-shot execution over the current Ready queue (or a single Ticket) that exits automatically when complete.
  - `aegis-harness stop [--force]` — graceful drain by default (and on first `Ctrl-C`): stops claiming new **Ready Tickets**, finishes active runs cleanly, then exits. `--force` (and second `Ctrl-C`) terminates child `agy` processes immediately, clears locks, preserves the git worktree, and transitions interrupted Tickets to **Escalation** (`reason: "aborted_by_user"`).
  - `aegis-harness status` — reports watcher state, active worktrees, and escalated Tickets.
- **Split-Privilege Execution Boundary**: Python owns all `git push`, PR creation, and tracker mutations on the host, while `Execute`, `Quality`, and `Reflect` invoke **Antigravity CLI (`agy -p`) natively** inside `--sandbox --mode auto` scoped to up to **N configurable parallel git worktrees** per repository (with an explicit per-repo opt-in for repos whose tests require network access).
- **Audit & Merge Boundary**: Full **Run Records** live in gitignored `.aegis/runs/` with concise summaries posted to the PR/Ticket, preserving **human-in-the-loop PR merges**.

## Considered Options
- **CI / Event-Driven (GitHub Actions)**: Zero local daemon and built-in concurrency locks, but slower feedback, CI timeout limits on long specs, and higher secret/prompt-injection exposure.
- **Local Dispatcher + Hooks (Chosen)**: Uses local credentials, native `agy` tooling, and git worktrees directly with fast iteration; trades away always-on cloud execution and team-wide shared runners.
- **Hybrid (Local Execute, CI Quality + Reflect)**: Keeps `Quality` un-bypassable in CI, but splits configuration, observability, and test environments across two runtimes.

## Consequences
- Every target repository owns its harness configuration alongside `.agents/`.
- The harness must handle local machine realities: stale locks after reboots/sleep, worktree cleanup, and enforcing true zero-context isolation for `Quality` even when running on the same host.
