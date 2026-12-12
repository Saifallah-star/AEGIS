---
name: spec-review
description: >-
  Run a zero-context Goldfish spec review gate on a design spec before ticket decomposition. Prompts to use the EGM plugin when detected, or falls back to a zero-context reviewer subagent in Spec Audit mode.
---

# Spec Review (Goldfish Gate)

Stress-test a specification cold before decomposing it into tickets. Models that draft a spec develop confirmation bias; this gate forces an independent, zero-context critique and structured triage.

## Process

### 1. Locate Target Spec

Identify the spec file to audit (typically `docs/designs/<feature-slug>.md` or `.scratch/<feature-slug>/spec.md`), plus `GLOSSARY.md` and any relevant `docs/adr/*.md` files. If no spec path was provided and multiple candidates exist, ask the user which spec to review.

### 2. Check for EGM Plugin & Prompt

Check whether the external Google EGM plugin skills/commands (`/egm-review` and `/egm-resolve`) are available in the current environment:

- **If EGM is detected**: Inform the user that EGM is available and ask via `ask_question` (or plain text if unavailable) whether to run:
  - `(Recommended)` **EGM (`/egm-review` + `/egm-resolve`)**
  - **Native zero-context `reviewer` subagent fallback**
- **If EGM is not detected**: Tell the user explicitly that the EGM plugin was not found in this environment, and proceed directly with the native zero-context fallback below.

### 3. Execute the Audit

- **EGM Path**: Run `/egm-review` against the spec file, then resolve every finding with `/egm-resolve`.
- **Native Zero-Context Fallback**: Spawn a fresh subagent via `invoke_subagent` (`TypeName: 'reviewer'`, `Role: 'Goldfish Spec Auditor'`, `Workspace: 'inherit'`) passing **only** the spec file path, `GLOSSARY.md` (if present), and relevant `docs/adr/*.md` paths—**zero conversation history**. Instruct it to run in **Spec Audit (Goldfish) Mode**:
  1. **Comprehension Test**: Paraphrase the system architecture, data flow, and boundaries cold to verify the spec is 100% self-contained.
  2. **Adversarial Critique & Implementation Readiness**: Probe for unstated assumptions, logical contradictions, incomplete data models, missing error handling, undefined terms, and vague completion criteria.
  3. Return structured `[BLOCKER]`, `[MAJOR]`, and `[NIT]` findings (without writing to `docs/reviews/`).

### 4. Triage Findings

Categorize every finding strictly using the four-action taxonomy:

- `PROPOSE FIX`: Propose a concrete spec edit and apply approved changes directly to the spec file.
- `CONTEST`: Reject a finding only with verified codebase evidence or an existing ADR invariant.
- `ESCALATE`: Surface genuine architectural forks or product trade-offs to the human (enforcing Rule 13 neutrality).
- `DECLINE`: Reject out-of-scope nits with a one-line justification.

## Completion Criterion

The gate passes when all `[BLOCKER]` and `[MAJOR]` findings are resolved (applied, contested with evidence, or explicitly accepted by the human) and the updated spec is saved. Stop and ask the user whether to proceed to `/to-tickets` or publish the spec.
