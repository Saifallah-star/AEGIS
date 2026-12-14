# Project Instructions

## General Rules
- Read relevant source files before changing code.
- Follow the existing architecture and conventions.
- Make the smallest coherent change that satisfies the task.
- Preserve unrelated user changes.
- Run targeted tests and inspect the final diff.
- Never claim unverified test results.
- Explain technical concepts in plain English using `GLOSSARY.md` terms when present; if an explanation does not land, re-pitch it simply without jargon.

## Adaptive Workflow Lanes
Choose the lightest lane that matches task scope (use `/aegis-router` when unsure):
- **Fast Lane (small bug / 1–2 files / <1 session)**: `/diagnosing-bugs` or `/tdd` → `/code-review` (with `security-audit`) → `/pr`.
- **Standard Lane (scoped feature / 1–3 tickets)**: `/grill-with-docs` → `/to-spec` → `/spec-review` → `/implement` → `/code-review` → `/pr`.
- **Full AEGIS Lane (multi-ticket / cross-module / epic)**: `/wayfinder` (optional) → `/grill-with-docs` → `/to-spec` → `/spec-review` → `/to-tickets` → `/implement-spec` → `/code-review` → `/pr` → `/drift-audit` + `/retro`.
- **Optional Automation Harness**: For unattended Ready Ticket runs, use `/harness` (or `aegis-harness`; see `docs/HARNESS.md`). There is no stateful repo mode; manual skills remain available whenever the Harness is stopped.

## Delegation
- Use `triage-agent` for evaluating issues/PRs, reproduction, and writing agent briefs (`skills/triage`, `skills/wizard`). Triage MUST NOT edit production source files; it stops after applying the state and brief.
- Use `architect` for requirements grilling, domain modeling, prototyping, epic wayfinding, module deepening, system specs, Goldfish gates, and ticket DAG decomposition (`skills/grill-with-docs`, `skills/domain-modeling`, `skills/codebase-design`, `skills/prototype`, `skills/wayfinder`, `skills/improve-codebase-architecture`, `skills/to-spec`, `skills/to-tickets`).
- Use `researcher` for substantial read-only exploration and primary-source documentation lookup (`skills/research`).
- Use `implementer` for clearly scoped code changes, TDD construction, and PR formatting (`skills/tdd`, `skills/codebase-design`, `skills/pr`).
- Use `debugger` for isolating hard/flaky bugs, hypothesis testing, and 50-run regression proofs (`skills/diagnosing-bugs`).
- Use `reviewer` for independent two-axis diff review (Standards + Security via `skills/security-audit` and Spec + AST drift via `skills/code-review`, persisting reports under `docs/reviews/`), zero-context Goldfish spec audits (`skills/spec-review`), and post-merge drift audits (`skills/drift-audit`).
- Keep trivial tasks in the primary agent.
- Parallelize only independent work with clear file ownership (prefer `Workspace: "share"` or `run_workflow`).
- Avoid duplicate investigations and redundant agent reports.

## Context Efficiency
- Read only relevant files.
- Request concise reports with file paths and evidence.
- Do not paste full files or large logs into the main conversation.
- Use `/handoff` when switching sessions, directories, or colleagues mid-phase, and `/compact` at phase boundaries before context degrades.
- Verify delegated changes before integrating them.

## Agent skills

### Issue tracker

Issues and Specs are tracked in GitHub Issues (`Saifallah-star/AEGIS`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.
