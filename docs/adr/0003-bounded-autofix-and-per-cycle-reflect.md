# 0003: Bounded Auto-Fix Loop and Per-Cycle Reflect Draft PRs

## Status
accepted

## Context
When `Quality` rejects an `Execute` pull request, the harness can either halt immediately for a human or feed findings back into `Execute`. Similarly, `Reflect` can run after every cycle, only post-merge, or in batches.

## Decision
1. **Bounded Auto-Fix Loop**: `Quality` runs in a fresh zero-context session and writes a structured review report under `docs/reviews/`. On blocking defects, the harness routes that report back to `Execute` up to a configurable **Retry Budget** (default `N = 2`, 3 total attempts) before transitioning the Ticket to **Escalation**. Every attempt and verdict is logged in the **Run Record**.
2. **Per-Cycle Reflect Draft PR**: `Reflect` runs after every `Execute`+`Quality` cycle and opens a dedicated draft PR proposing updates to `AGENTS.md` and skills, leaving cross-PR conflict resolution and promotion to the human.

## Considered Options
- **Halt immediately on Quality failure**: Lowest token cost, but forces human intervention on minor mechanical fixes.
- **Route by severity**: Auto-fixes style/test issues while escalating security/spec drift, but requires brittle defect-severity parsing.
- **Batched or post-merge Reflect**: Reduces draft PR volume and conflicts across parallel runs, but delays or misses learnings from stalled/escalated sessions.

## Consequences
- Every Ticket run produces a complete audit trail (**Run Record**) covering all remediation cycles.
- Parallel worktrees (`N > 1`) may produce concurrent `Reflect` draft PRs touching `AGENTS.md`; humans intentionally act as the merge/conflict gate for steering-rule changes.
