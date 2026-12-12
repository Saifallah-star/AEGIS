# 0003: Bounded Auto-Fix Loop and Per-Cycle Reflect Draft PRs

## Status
accepted

## Context
When `Quality` rejects an `Execute` pull request, the harness can either halt immediately for a human or feed findings back into `Execute`. Similarly, `Reflect` can run after every cycle, only post-merge, or in batches.

## Decision
1. **Schema-Enforced Stage Contracts & Bounded Auto-Fix Loop**:
   - All three stages (`Execute`, `Quality`, `Reflect`) run via `agy -p --output-format json --json-schema <schema>` with configurable per-stage `--print-timeout`.
   - `Quality` always runs in a fresh zero-context session (no `-c`/`--resume`), writes a structured review report under `docs/reviews/`, and returns a schema-validated JSON verdict (`APPROVE` or `REQUEST_CHANGES`, `review_path`, `blocking_count`, `summary`). Python verifies schema conformance, `review_path` existence, and verdict/count consistency before acting.
   - Only genuine `Quality` `REQUEST_CHANGES` verdicts consume the configurable **Retry Budget** (default `N = 2`, 3 total attempts) before transitioning the Ticket to **Escalation**.
   - Stage timeouts, non-zero exits, or malformed/contradictory JSON on `Execute` or `Quality` skip retries and transition immediately to **Escalation** (preserving the worktree for human inspection). `Reflect` errors log a warning in the **Run Record** without failing the Ticket PR.
2. **Per-Cycle Reflect Draft PRs (with No-Op Suppression)**:
   - `Reflect` runs after every `Execute`+`Quality` cycle (including escalated cycles) and logs its analysis to the **Run Record**.
   - It opens a dedicated draft PR targeting `AGENTS.md`, skills, or automated checks **only when concrete edits are proposed**; clean cycles with nothing to change record `"no changes proposed"` and skip opening an empty PR. Human review resolves any cross-PR conflicts.

## Considered Options
- **Halt immediately on Quality failure**: Lowest token cost, but forces human intervention on minor mechanical fixes.
- **Regex-parse markdown verdicts**: Avoids JSON schemas, but is brittle against wording drift and risks misclassifying a failed review as approved.
- **Retry timeouts and CLI crashes against Retry Budget**: Recovers from transient hiccups, but risks burning 3× token quota on hung tests or broken CLI flags.
- **Always open a Reflect draft PR per cycle (even on no-ops)**: Guarantees a PR artifact every run, but generates empty PR noise on smooth runs.
- **Batched or post-merge Reflect**: Reduces draft PR volume across parallel runs, but delays or misses learnings from stalled/escalated sessions.

## Consequences
- Every Ticket run produces a complete audit trail (**Run Record**) covering all remediation cycles, verdicts, and escalation reasons.
- Because infra/timeout failures escalate immediately while genuine review defects retry up to `N` times, token spend stays bounded without masking broken runs.
- Parallel worktrees (`N > 1`) may still produce concurrent `Reflect` draft PRs touching `AGENTS.md` when multiple cycles propose rule edits; humans intentionally act as the merge/conflict gate for steering-rule changes.
