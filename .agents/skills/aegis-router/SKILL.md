---
name: aegis-router
description: >-
  Router to help choose the right AEGIS workflow lane, skill, or subagent for your situation. Use when the user asks for guidance on which skill to use, is unsure how to proceed, or invokes /aegis-router.
---

# AEGIS Workflow Router

Before stating what a skill does or recommending a step be skipped, read that skill's `SKILL.md`: the summaries here are for orientation only.

## Adaptive Workflow Lanes

Pick the lightest lane that matches the blast radius of the work:

| Lane | When to Use | Path |
| :--- | :--- | :--- |
| **Fast Lane** | Small bug fix, 1–2 files, <1 session, clear scope | `/diagnosing-bugs` or `/tdd` → `/code-review` (with `security-audit`) → `/pr` |
| **Standard Lane** | Scoped feature, 1–3 tickets, moderate ambiguity | `/grill-with-docs` → `/to-spec` → `/spec-review` → `/implement` → `/code-review` → `/pr` |
| **Full AEGIS Lane** | Multi-ticket feature, cross-module refactor, or epic | `/wayfinder` (optional) → `/grill-with-docs` → `/to-spec` → `/spec-review` → `/to-tickets` → `/implement-spec` → `/code-review` → `/pr` → `/drift-audit` + `/retro` |

---

## The Main Flow: Idea → Ship

1. **`/grill-with-docs`** sharpens the idea by interview. It runs the `/grilling` primitive plus `/domain-modeling`, retaining settled terms in `GLOSSARY.md` and hard-to-reverse decisions in `docs/adr/`. (For a stateless interview with no repo docs, invoke `/grilling` directly.)
2. **Branch: can you settle every question in conversation?** If a question needs a runnable answer (state, business logic, or UI), detour through a throwaway prototype bridged by **`/handoff`**:
   - **`/handoff`** out, open a fresh session,
   - **`/prototype`** to answer the question with throwaway code,
   - **`/handoff`** back what you learned into the main thread.
3. **Branch: is this a multi-session or multi-ticket build?**
   - **Yes** → **`/to-spec`** (turn the thread into a spec under `docs/designs/<feature>.md`).
     - **Mandatory Goldfish Gate**: Run **`/spec-review`** on the draft spec (prompts to use `/egm-review` + `/egm-resolve` when the EGM plugin is detected, or falls back to a zero-context `reviewer` subagent in Spec Audit mode) before writing tickets.
     - Once approved, run **`/to-tickets`** to split the verified spec into tracer-bullet tickets with explicit **blocking edges**. Then execute one of two ways:
       - **`/implement`** per ticket, clearing context between tickets.
       - **`/implement-spec`** for the whole spec on one **integration branch**, dispatching `implementer` subagents across the ready **frontier** in parallel using Antigravity's native `Workspace: "share"` or `run_workflow`.
   - **No** → **`/implement`** right here in the same context window.

   Either way, code is built via **`/tdd`** (one red-green-refactor slice at a time) and gated by **`/code-review`** (Standards + Security via **`/security-audit`** + Spec/AST drift), persisting reports under `docs/reviews/`. When ready to ship, **`/pr`** formats the pull request body with visuals, verification proof, and blast-radius analysis.

4. **`/retro` & `/drift-audit`** close the loop:
   - **`/drift-audit`** checks merged code against specs and ADRs post-merge (prompts for `/egm-drift-report` when EGM is detected, or falls back to a zero-context `reviewer` subagent).
   - **`/retro`** improves the agent's **environment** (deterministic checks, linters, navigation pointers, `CODING_STANDARDS.md`, `AGENTS.md`).

### Context Hygiene

Keep steps 1–3 in **one unbroken context window** until after `/to-tickets` so grilling, spec, and tickets share the same reasoning. If the session approaches the smart zone (~150k tokens) before `/to-tickets`, `/compact` at the nearest phase boundary (see [PHASE-BOUNDARIES.md](PHASE-BOUNDARIES.md)).

---

## On-Ramps

- **Incoming bugs, requests, or external PRs** → **`/triage`** (`triage-agent`). Classifies into the 5-state machine, reproduces bugs, and writes `AGENT-BRIEF.md`. Never edits production code.
- **Hard, flaky, or intermittent bug** → **`/diagnosing-bugs`** (`debugger`). Enforces the 6-phase scientific loop (reproduce → isolate → hypothesize → instrument → fix → 50-run stress verify).
- **Huge, foggy greenfield or epic effort** → **`/wayfinder`** (`architect`). Charts a shared map of decision tickets and resolves them until the fog clears, then merges onto `/to-spec`.

## Codebase Health & Security

- **`/improve-codebase-architecture`**: Scans for deep-module refactoring candidates and generates an interactive HTML candidate report.
- **`/security-audit`**: Standalone pre-merge security audit (secrets, injection sinks, auth boundaries, insecure defaults, dependency hygiene). Also integrated into `/code-review`.

## Vocabulary Underneath

- **`/domain-modeling`**: Ubiquitous domain language (`GLOSSARY.md`) and ADRs (`docs/adr/`).
- **`/codebase-design`**: Deep-module vocabulary (depth, seam, adapter, leverage, locality) used by `architect` and `implementer`.

## Standalone & Support Skills

- **`/grilling`**: Core stateless design-tree interview primitive (used internally by `grill-with-docs`, `triage`, `wayfinder`, and `improve-codebase-architecture`).
- **`/prototype`**: Throwaway logic or UI exploration on a `prototype/<name>` branch.
- **`/research`**: Background read-only primary-source investigation (`researcher`).
- **`/handoff`**: Portable markdown context serialization for switching sessions, directories, or colleagues.
- **`/harness`**: Control the optional local Automation Harness (`aegis-harness`) from chat (`watch`, `run [--ticket <id>]`, `status`, `stop [--force]`) for unattended `Execute → Quality → Reflect` runs; manual skills stay available whenever it is stopped.
- **`/wizard`**: Interactive bash script generator for human-only operations (cloud provisioning, secrets, OAuth).
- **`/writing-for-agents`**: Style guide and anti-glazing standards for agent-facing docs, skills, and `AGENTS.md`.

## Precondition

**`/aegis-setup`**: Run once per repository to configure the issue tracker (`docs/agents/issue-tracker.md`), triage labels (`docs/agents/triage-labels.md`), domain doc layout (`docs/agents/domain.md`), and optional Automation Harness config (`.aegis/harness.json`).
