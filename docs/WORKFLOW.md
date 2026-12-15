# AEGIS Engineering Workflow & Architecture

<table>
  <tr>
    <td width="190" align="center" valign="middle">
      <img src="identity/AEGIS_architect.png" alt="AEGIS Mascot Reviewing Architectural Blueprint" width="170">
    </td>
    <td valign="middle">
      <p>This is the single canonical guide to the <strong>AEGIS</strong> system architecture, adaptive workflow lanes, and 10-step engineering lifecycle for <strong>Google Antigravity (<code>agy</code>) / Gemini CLI</strong>.</p>
      <p>For a quick repository overview, see <a href="../README.md">README.md</a>. For deep-dive runtime mechanics, subagent permission matrices, artifact flow maps, and concrete walkthroughs, see <a href="../illustration.md">illustration.md</a>.</p>
    </td>
  </tr>
</table>

---

## 1. System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Developer / User                         │
└────────────────────────────────┬────────────────────────────────┘
                                 │ Prompts / Slash Commands
                                 ▼
┌─────────────────────────────────────────────────────────────────┐
│               Primary Agent (Antigravity / agy)                 │
│   • Progressive Disclosure Index (27 Skills, ~1,250 tokens)     │
│   • Steering Rules (AGENTS.md)                                  │
│   • Native Orchestration (invoke_subagent, run_workflow)        │
└───────────────┬────────────────────────────────┬────────────────┘
                │ On-Demand Activation           │ Autonomous Dispatch
                ▼                                ▼
┌───────────────────────────────┐ ┌───────────────────────────────┐
│        .agents/skills/        │ │       .agents/agents/         │
│  • 27 Modular Skills          │ │  • triage-agent (intake)      │
│  • Templates & Scripts        │ │  • architect (design & DAG)   │
│  • Co-located References      │ │  • researcher (read-only)     │
│                               │ │  • implementer (TDD & PR)     │
│                               │ │  • debugger (6-phase loop)    │
│                               │ │  • reviewer (diff + spec)     │
└───────────────────────────────┘ └───────────────────────────────┘
```

### Progressive Disclosure
At session start, Antigravity loads only the YAML frontmatter (`name` and `description`) of each skill under `.agents/skills/<name>/SKILL.md`. Full instructions and supporting files (`mocking.md`, `DEEPENING.md`, `PHASE-BOUNDARIES.md`, etc.) are read on demand when activated.

---

## 2. Adaptive Workflow Lanes

Do not run the full 10-step pipeline for trivial changes. Pick the lightest lane matching task scope (or invoke `/aegis-router`):

| Lane | Scope | Workflow |
| :--- | :--- | :--- |
| **Fast Lane** | Small bug fix or 1–2 file change (<1 session) | `/diagnosing-bugs` or `/tdd` → `/code-review` (includes `/security-audit`) → `/pr` |
| **Standard Lane** | Scoped feature (1–3 tickets, clear domain) | `/grill-with-docs` → `/to-spec` → `/spec-review` → `/implement` → `/code-review` → `/pr` |
| **Full AEGIS Lane** | Multi-ticket feature, cross-module refactor, or epic | `/wayfinder` (optional) → `/grill-with-docs` → `/to-spec` → `/spec-review` → `/to-tickets` → `/implement-spec` → `/code-review` → `/pr` → `/drift-audit` + `/retro` |

---

## 3. The 10-Step Full Lifecycle

<table>
  <tr>
    <td valign="middle">
      <p>All phases are <strong>prompt-driven or explicitly orchestrated</strong> (never rely on assumed background magic; verify every gate explicitly). Follow the mascot through the 10-step lifecycle below — from initial intake and dialectic grilling to concurrent TDD execution, two-axis review, and post-merge drift audits.</p>
    </td>
    <td width="155" align="center" valign="middle">
      <img src="identity/Full_AEGIS.png" alt="AEGIS Mascot" width="135">
    </td>
  </tr>
</table>

1. **Intake & Triage (`/triage`, `/diagnosing-bugs`, `triage-agent`)**
   - Evaluates incoming issues/external PRs through the 5-state machine (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`).
   - Checks redundancy and `.out-of-scope/*.md`, reproduces bugs, and writes `AGENT-BRIEF.md`.
   - For human-only steps (credentials, dashboards), generates an interactive script via `/wizard`.
   - **Hard boundary**: `triage-agent` never edits production source files.

2. **Dialectic Grilling & Domain Modeling (`/grill-with-docs`, `/domain-modeling`, `/prototype`, `/wayfinder`, `architect`)**
   - Works the design tree frontier one round of interactive MCQ questions at a time (`/grilling`, with plain-Markdown fallback), enforcing **Rule 13 Architectural Neutrality** on major trade-offs and **Anti-Glazing** tone rules.
   - Updates `GLOSSARY.md` and `docs/adr/000X-*.md` **inline** as decisions settle (never batched at the end).
   - For high-risk UI or state questions, detours via `/handoff` → `/prototype` → `/handoff`.
   - For epic-scale ambiguity, starts with `/wayfinder` before merging into `/to-spec`.

3. **Living Spec Synthesis (`/to-spec`, `/codebase-design`, `architect`)**
   - Synthesizes settled decisions into `docs/designs/<feature-slug>.md` (or `.scratch/<feature-slug>/spec.md`) without re-interviewing the user.
   - Identifies the highest-level public test seam and avoids fragile file-path/code-snippet coupling.

4. **The Goldfish Review Gate (`/spec-review`, `reviewer`)**
   - Stress-tests the draft spec cold with **zero conversation history** to eliminate author confirmation bias.
   - Detects whether the optional Google EGM plugin (`/egm-review` + `/egm-resolve`) is installed and prompts you to use it, or falls back directly to a fresh zero-context `reviewer` subagent in **Spec Audit (Goldfish) Mode** with only the spec file, `GLOSSARY.md`, and relevant ADRs.

5. **Spec Defect Resolution (`/spec-review` Triage)**
   - Resolves every Goldfish finding using structured taxonomy: `PROPOSE FIX`, `CONTEST` (requires code/ADR evidence), `ESCALATE` (human decision), or `DECLINE`.
   - Loops until 0 `[BLOCKER]` and 0 `[MAJOR]` findings remain.

6. **Tracer-Bullet DAG Decomposition (`/to-tickets`, `architect`)**
   - Splits the verified spec into vertical-slice tickets with explicit blocking edges (`Blocked by`), sized to fit a single fresh context window.
   - Uses expand–contract sequencing for wide mechanical refactors.

7. **Concurrent TDD Implementation (`/implement-spec`, `/implement`, `/tdd`, `implementer`)**
   - Dispatches `implementer` subagents across the unblocked ticket frontier on a single integration branch.
   - Uses native Antigravity `invoke_subagent(..., Workspace="share")` (or `run_workflow` for large DAGs) for isolated working copies, falling back to manual git worktrees when needed.
   - Enforces Red → Green → Refactor at public seams. For flaky/hard defects, delegates to `debugger` (`/diagnosing-bugs`) with 50-run stress verification.

8. **Two-Axis Code Review + Security Audit (`/code-review`, `/security-audit`, `reviewer`)**
   - Runs two parallel zero-context audits against `<fixed-point>...HEAD`:
     - **Standards & Security Axis**: Documented repo standards, 12 Fowler smells, and the `security-audit` checklist (secrets, injection sinks, auth/IDOR, insecure defaults, dependency hygiene).
     - **Spec & AST Drift Axis**: Acceptance criteria, ADR invariants, missing features, incomplete models, logic shortcuts, and scope creep.
   - Persists the full report to `docs/reviews/{YYYY-MM-DD}_{target}_review.md` and returns only a concise executive summary + verdict (`APPROVE`, `REQUEST_CHANGES`, `COMMENT`).

9. **Visual Blast-Radius PR (`/pr`, `implementer` / Primary)**
   - Formats the PR description with the smallest visual showing the change, before/after verification proof, and a one-way vs. two-way door risk call.

10. **Drift Audit, Codebase Health & Retro (`/drift-audit`, `/retro`, `/improve-codebase-architecture`, `/writing-for-agents`)**
    - Runs `/drift-audit` to audit post-merge code against `docs/designs/` and `docs/adr/` (prompts for `/egm-drift-report` when EGM is detected, or falls back to a zero-context `reviewer` subagent).
    - Runs `/retro` to convert recurring mistakes into deterministic linters, hooks, or lean `CODING_STANDARDS.md` / `AGENTS.md` updates.
    - Periodically runs `/improve-codebase-architecture` to surface module-deepening candidates.

---

## 4. Repository Setup Precondition

<table>
  <tr>
    <td width="130" align="center" valign="middle">
      <img src="identity/AEGIS_welcome.png" alt="AEGIS Mascot Welcome" width="110">
    </td>
    <td valign="middle">
      Run <code>/aegis-setup</code> once in any target repository to scaffold <code>docs/agents/issue-tracker.md</code>, <code>docs/agents/triage-labels.md</code>, <code>docs/agents/domain.md</code>, and optional Automation Harness config (<code>.aegis/harness.json</code>), then register them in <code>AGENTS.md</code>.
    </td>
  </tr>
</table>

---

## 5. Optional Automation Harness (`/harness`)

For unattended backlog execution across **Ready Tickets** without locking out manual skills, enable the optional **AEGIS Automation Harness** (`aegis-harness`) during `/aegis-setup` and control it from bash or in-chat via `/harness` (`watch`, `run [--ticket <id>]`, `status`, `stop [--force]`). See [docs/HARNESS.md](./HARNESS.md) for the Split-Privilege `Execute → Quality → Reflect` architecture, Escalation triggers, and low-level walkthrough.
