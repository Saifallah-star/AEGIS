# AEGIS Deep Technical Architecture & Operational Reference

<table>
  <tr>
    <td width="190" align="center" valign="middle">
      <img src="docs/identity/Full_AEGIS.png" alt="AEGIS Mascot" width="170">
    </td>
    <td valign="middle">
      <p>This document contains the low-level runtime mechanics, subagent permission matrices, artifact dependency maps, security/quality gate specifications, and concrete operational walkthroughs that are <strong>not</strong> summarized in <a href="README.md">README.md</a>.</p>
    </td>
  </tr>
</table>

## Table of Contents

1. [Runtime Mechanics & Context Economics](#1-runtime-mechanics--context-economics)
2. [Adaptive Workflow Lane Sequence Diagrams](#2-adaptive-workflow-lane-sequence-diagrams)
3. [Subagent Tool-Permission & Boundary Matrix](#3-subagent-tool-permission--boundary-matrix)
4. [File Artifact & Context-Pointer Flow Map](#4-file-artifact--context-pointer-flow-map)
5. [Quality, Security & Validation Gate Specifications](#5-quality-security--validation-gate-specifications)
6. [Concrete Operational Walkthroughs](#6-concrete-operational-walkthroughs)

---

## 1. Runtime Mechanics & Context Economics

### Progressive Disclosure Token Budget
Antigravity does **not** load full skill bodies at session startup. Instead, it injects only the YAML `name` and `description` fields from `.agents/skills/*/SKILL.md`:

- **Index Footprint**: 26 skills × ~46 tokens average ≈ **~1,200 tokens** total at session start.
- **On-Demand Loading**: Full `SKILL.md` bodies and co-located references (e.g., `tdd/mocking.md`, `codebase-design/DEEPENING.md`, `aegis-router/PHASE-BOUNDARIES.md`) are loaded only when invoked.
- **Smart Zone Hygiene (~150k tokens)**:
  - Keep **Grilling → Spec → Goldfish Resolution → Ticket DAG** in one unbroken context window so architectural rationale is not lost before tickets are written.
  - Once `/to-tickets` publishes self-contained vertical slices, clear context or dispatch isolated subagents: each ticket is designed to fit in a **single fresh context window**.

### Phase-Boundary Decision Tree
At any boundary between phases (per [PHASE-BOUNDARIES.md](.agents/skills/aegis-router/PHASE-BOUNDARIES.md)), choose in strict priority order:
1. **Continue** — Context is well below the smart zone and prior primary sources are still needed.
2. **`/clear`** — Next phase starts from a self-contained artifact (e.g., a published ticket) and prior chat carries zero needed state.
3. **`/handoff`** — Crossing a directory, harness, or colleague boundary, or forking a mid-phase `/prototype` detour.
4. **Subagent (`invoke_subagent`)** — Tightly scoped investigation, zero-context Goldfish audit, or parallel ticket implementation.
5. **`/compact`** — Approaching the smart zone mid-pipeline before tickets are published.

### Concurrency & Workspace Isolation Modes
AEGIS replaces fragile manual git worktree scripting with Antigravity's native workspace primitives:

| Mode | Antigravity Primitive | When AEGIS Uses It | Cleanup Semantics |
| :--- | :--- | :--- | :--- |
| **Shared Read-Only** | `invoke_subagent(..., Workspace="inherit")` | `researcher`, zero-context Goldfish spec review, Standards/Spec review subagents | No extra copy; zero merge cost |
| **Isolated Working Copy** | `invoke_subagent(..., Workspace="share")` | Concurrent `implementer` workers on the unblocked ticket frontier in `/implement-spec` | Coordinator merges branch onto integration branch, then terminates worker via `manage_subagents` |
| **Programmatic DAG Fan-Out** | `run_workflow` (`parallel()` + `phase()`) | Large specs (3+ concurrent tickets per wave) or multi-module security/architecture audits | Deterministic wave synchronization in Python |
| **Manual Git Worktree (Fallback)** | `git worktree add` via `run_command` | Environments where `Workspace="share"` is unavailable | Coordinator removes worktrees in Step 9 of `/implement-spec` |

---

## 2. Adaptive Workflow Lane Sequence Diagrams

### A. Fast Lane (Small Bug or 1–2 File Change, <1 Session)
Skips grilling, specs, and ticket DAGs while preserving TDD, security auditing, and two-axis review.

```mermaid
sequenceDiagram
    participant U as Developer
    participant P as Primary Agent
    participant D as debugger / implementer
    participant R as reviewer

    U->>P: Report scoped bug or small change
    P->>D: Dispatch (diagnosing-bugs or tdd)
    D->>D: RED failing test -> GREEN minimal fix -> Refactor
    D-->>P: Diff + test/stress-run proof
    P->>R: /code-review (Standards + Security + Diff check)
    R->>R: Persist docs/reviews/{date}_{ref}_review.md
    R-->>P: Executive summary + [APPROVE]
    P-->>U: /pr body with proof & blast-radius
```

### B. Full AEGIS Lane with Native Goldfish Fallback
Shows how the zero-context Goldfish Gate works identically whether the external Google EGM plugin is installed or not.

```mermaid
sequenceDiagram
    participant U as Developer
    participant A as architect (Elephant)
    participant G as Goldfish (Zero-Context Subagent)
    participant P as Primary Coordinator
    participant I as implementer (Workspace: share)
    participant R as reviewer

    U->>A: /grill-with-docs (or /wayfinder for epics)
    A->>A: Update GLOSSARY.md & docs/adr/*.md inline
    A-->>U: Exit Contract: Stop & await next command
    U->>A: /to-spec
    A->>A: Write docs/designs/<slug>.md
    A->>G: /spec-review (prompts for EGM if installed, else zero-context reviewer in Spec Audit Mode)
    Note over G: Receives ONLY spec + GLOSSARY.md + ADRs (0 chat history)
    G-->>A: Comprehension paraphrase + [BLOCKER]/[MAJOR]/[NIT] findings
    A->>A: Triage via PROPOSE FIX / CONTEST / ESCALATE / DECLINE
    U->>A: /to-tickets (after 0 Blockers & 0 Majors)
    A->>A: Publish vertical-slice DAG with Blocked-by edges
    U->>P: /implement-spec
    par Unblocked Frontier Wave
        P->>I: Ticket 01 (Workspace: share, /tdd)
        P->>I: Ticket 02 (Workspace: share, /tdd)
    end
    I-->>P: Commits + targeted test proof
    P->>P: Merge wave to integration branch & launch next frontier
    P->>R: /code-review (parallel Standards+Security & Spec+AST Drift)
    R->>R: Write docs/reviews/{date}_{branch}_review.md
    R-->>P: Verdict [APPROVE] + report link
    P-->>U: /pr + post-merge /drift-audit & /retro
```

---

## 3. Subagent Tool-Permission & Boundary Matrix

Every subagent under `.agents/agents/*/agent.md` uses **native Antigravity CLI tool names** and enforces strict write-path boundaries:

| Mascot | Subagent | Model | Native Tools | Allowed Write Paths | Hard Prohibitions | Bound Skills |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| <img src="docs/identity/AEGIS_triage.png" alt="AEGIS Triage Agent" width="60"> | **`triage-agent`** | `inherit` | `read_file`, `write_file`, `edit_file`, `run_command` | `.out-of-scope/*.md`, `.scratch/` briefs, wizard scripts only | **NEVER** edit production code, tests, or build configs; stops after state + brief | `triage`, `wizard` |
| <img src="docs/identity/AEGIS_architect.png" alt="AEGIS Architect" width="60"> | **`architect`** | `inherit` | `read_file`, `write_file`, `edit_file`, `run_command`, `invoke_subagent` | `GLOSSARY.md`, `docs/adr/*`, `docs/designs/*`, `.scratch/*`, `prototype/*` | **NEVER** write production feature logic; stops after grilling exit contract | `grill-with-docs`, `domain-modeling`, `codebase-design`, `prototype`, `wayfinder`, `improve-codebase-architecture`, `to-spec`, `to-tickets` |
| <img src="docs/identity/AEGIS_researcher.png" alt="AEGIS Researcher" width="60"> | **`researcher`** | `flash` | `read_file`, `search_web`, `run_command` | **NONE** (strictly read-only; coordinator saves shared notes) | **NEVER** modify files; `run_command` restricted to read-only inspection (`rg`, `find`, `git log`) | `research` |
| <img src="docs/identity/AEGIS_implementer.png" alt="AEGIS Implementer" width="60"> | **`implementer`** | `inherit` | `read_file`, `write_file`, `edit_file`, `run_command` | Assigned ticket's owned files + tests only | **NEVER** weaken validation/tests, edit unowned files concurrently, or claim unrun tests passed | `tdd`, `codebase-design`, `pr` |
| <img src="docs/identity/AEGIS_debugger.png" alt="AEGIS Debugger" width="60"> | **`debugger`** | `inherit` | `read_file`, `write_file`, `edit_file`, `run_command` | Minimal reproduction test + targeted root-cause fix | **NEVER** apply speculative fixes without a red repro; must clean up temporary probes | `diagnosing-bugs` |
| <img src="docs/identity/AEGIS_guard.png" alt="AEGIS Reviewer" width="60"> | **`reviewer`** | `inherit` | `read_file`, `write_file`, `run_command`, `invoke_subagent` | **`docs/reviews/*` ONLY** (Diff Review Mode; read-only in Spec Audit Mode) | **NEVER** edit production source files, tests, or configs; read-only verification commands only | `code-review`, `security-audit`, `spec-review`, `drift-audit` |

---

## 4. File Artifact & Context-Pointer Flow Map

AEGIS minimizes token waste by passing **file paths (context pointers)** instead of copying prose between agents:

| Artifact Path | Written By | Read By | Purpose & Lifecycle Rule |
| :--- | :--- | :--- | :--- |
| `docs/agents/issue-tracker.md`<br>`docs/agents/triage-labels.md`<br>`docs/agents/domain.md` | `/aegis-setup` | `triage`, `to-spec`, `to-tickets`, `implement-spec`, `code-review`, `wayfinder` | Per-repo tracker CLI commands, label mappings, and single vs. multi-context glossary layout. |
| `GLOSSARY.md` | `architect` (`domain-modeling`) | All agents | Ubiquitous domain vocabulary; updated **inline** the moment a fuzzy term is resolved. |
| `docs/adr/000X-<slug>.md` | `architect` (`domain-modeling`) | `to-spec`, `to-tickets`, `reviewer`, `retro` | Immutable architectural invariants for hard-to-reverse decisions. |
| `.out-of-scope/<slug>.md` | `triage-agent` (`triage`) | `triage-agent` | Prior rejected enhancement knowledge base (never used for already-built features). |
| `docs/designs/<slug>.md` (or `.scratch/<slug>/spec.md`) | `architect` (`to-spec`) | Goldfish reviewer, `to-tickets`, `implement-spec`, `reviewer` | Formal living specification pinned to high-level test seams. |
| `.scratch/<slug>/issues/<NN>-<slug>.md` | `architect` (`to-tickets`) | `implement-spec`, `implementer` | Local-tracker vertical-slice tickets with explicit `Blocked by` edges. |
| `.scratch/<slug>/research.md` | Primary Coordinator (from `researcher` output) | `implementer` workers | Shared cited codebase/API findings written once so parallel workers don't repeat discovery. |
| `docs/reviews/{YYYY-MM-DD}_{target}_review.md` | `reviewer` (`code-review`) | Developer, `implementer` (remediation), `retro` | Full two-axis + security audit report; chat pane receives only executive summary + link. |

---

## 5. Quality, Security & Validation Gate Specifications

<table>
  <tr>
    <td valign="middle">
      <p>Every AEGIS specification and diff passes through deterministic automated checks and zero-context adversarial gates before merge — blocking defects, security vulnerabilities, and architectural drift at the boundary.</p>
    </td>
    <td width="155" align="center" valign="middle">
      <img src="docs/identity/AEGIS_guard.png" alt="AEGIS Mascot in Guard Stance" width="135">
    </td>
  </tr>
</table>

### A. Goldfish Triage Taxonomy (Spec Gate)
Every finding raised during Step 4 (`/spec-review`, via EGM or zero-context `reviewer` in Spec Audit Mode) must receive one of four dispositions before `/to-tickets` is allowed to run:
- **`PROPOSE FIX`**: Patch `docs/designs/<slug>.md` directly and re-verify.
- **`CONTEST`**: Reject only with verified codebase evidence or an existing ADR citation.
- **`ESCALATE`**: Surface genuine architectural/business forks to the human under Rule 13 (up to 3 neutral options).
- **`DECLINE`**: Reject out-of-scope nits with explicit justification.

### B. Two-Axis + Security Review Gate (`/code-review` + `/security-audit`)
1. **Standards & Security Axis** (zero-context subagent 1):
   - **Security Checklist** (`security-audit`): (1) Secrets/credentials in code/logs, (2) SQL/command/path/XSS/deserialization injection sinks, (3) Auth/IDOR/trust-boundary checks, (4) Weak crypto, permissive CORS, unbounded inputs, (5) Dependency hygiene.
   - **Documented Standards**: `CODING_STANDARDS.md` / `CONTRIBUTING.md` (overrides Fowler baseline).
   - **12 Fowler Smells** (always judgement calls): Mysterious Name, Duplicated Code, Feature Envy, Data Clumps, Primitive Obsession, Repeated Switches, Shotgun Surgery, Divergent Change, Speculative Generality, Message Chains, Middle Man, Refused Bequest.
2. **Spec & AST Drift Axis** (zero-context subagent 2):
   - Checks Missing Features, Incomplete Models, Logic Shortcuts, Architectural Divergence (ADR violations), and Scope Creep.
3. **Verdict Contract**: Any `[BLOCKER]` or `[MAJOR]` finding yields `REQUEST_CHANGES`; `APPROVE` requires 0 Blockers and 0 Majors across both axes.

### C. Automated Repository Validator (`scripts/validate_skills.py`)
Enforced via Git `pre-commit` hook (`./scripts/install_hooks.sh`) and runnable manually with `--strict`:
- **Frontmatter & Naming**: Verifies YAML `name`, `description`, `tools`, `subagent: true`, and folder-name alignment.
- **Token Weight**: Estimates progressive-disclosure index tokens per skill and flags descriptions >600 chars.
- **Native Tool Enforcement**: Flags legacy IDE tool names (`view_file`, `write_to_file`, `replace_file_content`, `grep_search`, `read_url_content`) in `agent.md` files.
- **Link & Anchor Integrity**: Verifies both relative file links and internal `#heading` anchors across skills, agents, `README.md`, `docs/WORKFLOW.md`, and `illustration.md`.
- **Drift & Orphan Detection**: Flags references to removed or renamed legacy skills and warns on orphan skills unreferenced by any agent or workflow doc.

---

## 6. Concrete Operational Walkthroughs

<p align="center">
  <img src="docs/identity/AEGIS_architect.png" alt="AEGIS Mascot Studying Blueprints" width="140">
</p>

### Scenario A: Multi-Ticket Feature (Full AEGIS Lane)
1. **Setup (once)**: Run `/aegis-setup` → creates `docs/agents/issue-tracker.md`, `triage-labels.md`, `domain.md`.
2. **Grill**: Run `/grill-with-docs` with `architect`. Settle ambiguous terms into `GLOSSARY.md` and record irreversible storage/auth choices in `docs/adr/0001-*.md`. `architect` stops at the Exit Contract.
3. **Spec + Goldfish**: Run `/to-spec` → writes `docs/designs/billing-webhooks.md`. `architect` spawns a zero-context Goldfish audit; resolves 2 `[MAJOR]` edge cases (idempotency key TTL + retry dead-lettering) via `PROPOSE FIX`.
4. **DAG**: Run `/to-tickets` → outputs 4 vertical-slice tickets (`01` webhook ingestion + signature verify, `02` idempotent ledger write blocked by `01`, `03` retry worker blocked by `01`, `04` admin replay UI blocked by `02` & `03`).
5. **Concurrent Execution**: Run `/implement-spec`:
   - Wave 1: `implementer` builds `01` via `/tdd` in `Workspace="share"`; merges to integration branch.
   - Wave 2: Two parallel `implementer` workers build `02` and `03` simultaneously in separate `Workspace="share"` copies; coordinator merges both and verifies full test suite.
   - Wave 3: `implementer` builds `04`; merges.
6. **Review & Ship**: `reviewer` runs `/code-review` (including `/security-audit`), writes `docs/reviews/2026-12-08_billing-webhooks_review.md`, and returns `[APPROVE]`. Primary agent generates `/pr` body and runs `/retro` post-merge.

### Scenario B: Intermittent Race Condition (Fast Lane)
1. **Dispatch**: Primary agent invokes `debugger` (`/diagnosing-bugs`).
2. **6-Phase Loop**:
   - *Reproduce*: Writes a deterministic concurrency test failing 4/10 runs.
   - *Isolate*: Strips HTTP layer down to the in-memory cache lock seam.
   - *Hypothesize*: H1 (missing mutex around read-modify-write), H2 (timer drift).
   - *Instrument*: Logs goroutine/thread acquisition timestamps; confirms H1, disproves H2.
   - *Fix*: Applies atomic lock guard and removes temporary probes.
   - *Verify*: Runs `50` consecutive iterations (`0/50` failures).
3. **Gate**: `reviewer` runs `/code-review` → `[APPROVE]` → `/pr`.

### Scenario C: Mid-Phase Prototype Detour (`/handoff` + `/prototype`)
1. During `/grill-with-docs`, an interactive filter-builder UI state model cannot be settled on paper.
2. Run `/handoff` to write a concise portable brief of the open UI question.
3. Open a fresh session on a `prototype/filter-builder` branch, run `/prototype` to build a single-file interactive HTML sketch, and validate the interaction with the user.
4. Run `/handoff` back with the settled state-machine snippet; inline only the decision-rich snippet into `/to-spec` and discard the throwaway UI scaffolding.

### Scenario D: Security-Gated Pre-Merge Catch
1. An `implementer` adds a `/api/exports/:id` download route that passes all unit tests.
2. During `/code-review`, the Standards & Security subagent executes the `security-audit` checklist and flags two `[BLOCKER]` findings:
   - Path traversal via unvalidated `filename` query parameter.
   - Missing tenant ownership check (IDOR) on `:id`.
3. `reviewer` writes the findings with exact line ranges and remediation patches to `docs/reviews/2026-12-08_exports_review.md` and returns `REQUEST_CHANGES`.
4. A single `implementer` fixes both blockers test-first (adding negative security tests), re-runs `/code-review` → `[APPROVE]`.
