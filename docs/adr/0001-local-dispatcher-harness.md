# 0001: Local Dispatcher and Worktree Runtime for the Harness

## Status
accepted

## Context
AEGIS needs an automated harness to chain `Execute`, `Quality`, and `Reflect` stages without manual skill invocation. The runtime could live in CI (e.g., GitHub Actions), run locally via a dispatcher and hooks, or split across both.

## Decision
The harness runs as a **portable repo template kit** (installed alongside `.agents/` via `/aegis-setup`), implemented in **Python 3 stdlib** and started explicitly via a **local CLI watcher** (e.g., `aegis-harness watch`). It dispatches up to **N configurable parallel git worktrees** per repository, invokes the **Antigravity CLI (`agy`) natively**, stores full **Run Records** in a gitignored local state directory (`.aegis/runs/`) with concise summaries posted to the PR/Ticket, and preserves **human-in-the-loop PR merges**.

## Considered Options
- **CI / Event-Driven (GitHub Actions)**: Zero local daemon and built-in concurrency locks, but slower feedback, CI timeout limits on long specs, and higher secret/prompt-injection exposure.
- **Local Dispatcher + Hooks (Chosen)**: Uses local credentials, native `agy` tooling, and git worktrees directly with fast iteration; trades away always-on cloud execution and team-wide shared runners.
- **Hybrid (Local Execute, CI Quality + Reflect)**: Keeps `Quality` un-bypassable in CI, but splits configuration, observability, and test environments across two runtimes.

## Consequences
- Every target repository owns its harness configuration alongside `.agents/`.
- The harness must handle local machine realities: stale locks after reboots/sleep, worktree cleanup, and enforcing true zero-context isolation for `Quality` even when running on the same host.
