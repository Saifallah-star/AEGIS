---
name: drift-audit
description: >-
  Audit merged or in-flight code against docs/designs/ specs and docs/adr/ invariants to catch silent architectural drift. Prompts to use the EGM plugin when detected, or falls back to a zero-context reviewer subagent.
---

# Spec & Architecture Drift Audit

Verify that implemented code has not silently drifted from specifications (`docs/designs/`), domain vocabulary (`GLOSSARY.md`), or architectural invariants (`docs/adr/`).

## Process

### 1. Identify Scope

Determine the target diff or commit range (e.g., `main...HEAD`, a merged PR, or a specific feature branch) and locate the matching spec(s) in `docs/designs/`, relevant ADRs in `docs/adr/`, and `GLOSSARY.md` (if present).

### 2. Check for EGM Plugin & Prompt

Check whether the external Google EGM plugin command (`/egm-drift-report`) is available in the current environment:

- **If EGM is detected**: Inform the user that EGM is available and ask via `ask_question` (or plain text if unavailable) whether to run:
  - `(Recommended)` **EGM (`/egm-drift-report`)**
  - **Native zero-context `reviewer` subagent fallback**
- **If EGM is not detected**: Tell the user explicitly that the EGM plugin was not found in this environment, and proceed directly with the native zero-context fallback below.

### 3. Execute the Drift Audit

- **EGM Path**: Run `/egm-drift-report` against the target spec(s) and merged/in-flight code.
- **Native Zero-Context Fallback**: Spawn a fresh subagent via `invoke_subagent` (`TypeName: 'reviewer'`, `Role: 'Architecture Drift Auditor'`, `Workspace: 'inherit'`) passing **only** the git commit range/diff, target `docs/designs/` spec paths, relevant `docs/adr/*.md` paths, and `GLOSSARY.md`—**zero conversation history**. Instruct it to compare actual code behavior against documented contracts and flag:
  - Missing fields, endpoints, states, or edge-case handling specified in the design.
  - Bypassed abstractions, violated module seams, or broken ADR invariants.
  - Undocumented behavioral shortcuts or terminology drift from `GLOSSARY.md`.

### 4. Convert Drift into Action

For each confirmed drift item, classify the remediation into one of three concrete actions and present them ordered by severity:

1. **Deterministic guardrail**: Add a linter rule, schema check, or test so the drift cannot recur (preferred for mechanical violations).
2. **Doc / ADR update**: Update the spec or supersede the ADR when the implementation diverged intentionally.
3. **Remediation ticket**: File a scoped follow-up ticket when the code must be brought back into alignment with the spec.

## Completion Criterion

All drift findings are reported with exact file/line references and a concrete remediation path. Do not edit production source code during the audit; ask the user which remediation items they want to execute next (or feed into `/retro`).
