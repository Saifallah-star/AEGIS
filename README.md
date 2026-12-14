<div align="center">
  <p><strong>AUTONOMOUS ENGINEERING GUIDANCE &amp; INTELLIGENCE SYSTEM</strong></p>

  <p>
    <strong>A protective layer for autonomous engineering — built for disciplined AI-assisted delivery.</strong><br>
    Specifications, quality gates, security audits, adversarial reviews, and verification from triage to merge.<br>
    Google Antigravity (<code>agy</code>) · Gemini CLI 
  </p>

  <img src="docs/identity/AEGIS.png" alt="AEGIS Shield Emblem" width="220">

  <h1>AEGIS</h1>



  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-D4A037?style=flat-square&labelColor=2B3440" alt="License: MIT"></a>
    <img src="https://img.shields.io/badge/built%20for-Google%20Antigravity%20%C2%B7%20Gemini%20CLI-1F9D8B?style=flat-square&labelColor=2B3440" alt="Built for Google Antigravity and Gemini CLI">
    <a href=".agents/skills/"><img src="https://img.shields.io/badge/skills-27%20modular-D4A037?style=flat-square&labelColor=2B3440" alt="27 Modular Skills"></a>
    <a href=".agents/agents/"><img src="https://img.shields.io/badge/subagents-6%20autonomous-D4A037?style=flat-square&labelColor=2B3440" alt="6 Autonomous Subagents"></a>
    <br>
    <a href="docs/WORKFLOW.md"><img src="https://img.shields.io/badge/lanes-Fast%20%C2%B7%20Standard%20%C2%B7%20Full%20AEGIS-1F9D8B?style=flat-square&labelColor=2B3440" alt="Adaptive Workflow Lanes"></a>
    <a href="illustration.md"><img src="https://img.shields.io/badge/spec%20gate-Goldfish%20%2B%20Native%20Fallback-1F9D8B?style=flat-square&labelColor=2B3440" alt="Goldfish Spec Gate with Native Fallback"></a>
    <img src="https://img.shields.io/badge/index%20weight-~1.2k%20tokens%20(%3C1%25%20context)-2B6CB0?style=flat-square&labelColor=2B3440" alt="Progressive Disclosure Index Weight: ~1.2k tokens (<1% context)">
  </p>
</div>





<p align="center">
  This repository combines two complementary engineering methodologies:
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <h3><a href="https://github.com/mattpocock/skills">Matt Pocock End-to-End Execution Framework</a></h3>
      <p><code>mattpocock/skills</code></p>
      <p>Deep modules, test-driven development (TDD), tracer-bullet ticket DAGs, isolated concurrent execution, and two-axis code reviews.</p>
      <p><a href="https://github.com/mattpocock/skills"><strong>View repository →</strong></a></p>
    </td>
    <td width="50%" valign="top">
      <h3><a href="https://github.com/google/elephant-goldfish-model">Google Elephant-Goldfish Model (EGM)</a></h3>
      <p><code>google/elephant-goldfish-model</code></p>
      <p>Spec-first design with a strict No-Code elephant session, zero-context Goldfish adversarial reviews (<code>/spec-review</code>, wrapping <code>/egm-review</code> + <code>/egm-resolve</code> when installed or a zero-context <code>reviewer</code> fallback), and post-merge AST drift detection (<code>/drift-audit</code>, wrapping <code>/egm-drift-report</code>).</p>
      <p><a href="https://github.com/google/elephant-goldfish-model"><strong>View repository →</strong></a></p>
    </td>
  </tr>
</table>

---

## Repository Purpose

1. **Curated Skills Catalog**: 27 modular Antigravity skills under [`.agents/skills/`](.agents/skills/), covering intake, MCQ grilling, domain modeling, prototyping, specs, Goldfish spec review, ticket DAGs, TDD, security auditing, two-axis reviews, drift audits, retrospectives, and Automation Harness control (`/harness`).
2. **Specialized Subagent Roster**: 6 autonomous subagents (`triage-agent`, `architect`, `researcher`, `implementer`, `debugger`, `reviewer`) under [`.agents/agents/`](.agents/agents/) using native Antigravity CLI tools and explicit write boundaries.
3. **Adaptive Workflow Lanes**: Right-sized Fast, Standard, and Full AEGIS lanes documented in [`docs/WORKFLOW.md`](docs/WORKFLOW.md).
4. **Optional Automation Harness**: Local Python 3.10+ stdlib dispatcher (`aegis-harness` / `/harness`) for unattended Split-Privilege `Execute → Quality → Reflect` runs across Ready Tickets, documented in [`docs/HARNESS.md`](docs/HARNESS.md).
5. **Deep Technical Runbook**: Runtime mechanics, subagent permission matrices, artifact flow maps, and operational walkthroughs in [`illustration.md`](illustration.md).

---

## Repository Structure

```
├── .agents/
│   ├── agents/           # 6 specialized autonomous subagents
│   │   ├── triage-agent/ # Issue/PR intake, bug repro, briefs & setup wizards
│   │   ├── architect/    # Grilling, ADRs, prototyping, wayfinding, specs & DAGs
│   │   ├── researcher/   # Read-only exploration & cited primary-source lookup
│   │   ├── implementer/  # Strict TDD construction, deep modules & PR formatting
│   │   ├── debugger/     # 6-phase scientific hypothesis testing & 50-run verify
│   │   └── reviewer/     # 2-axis diff review + Goldfish Spec Audit mode
│   └── skills/           # 27 Antigravity engineering skills
│       ├── aegis-router/                   # Adaptive workflow lane & skill router
│       ├── aegis-setup/                    # Issue tracker, triage, domain & harness setup
│       ├── code-review/                    # 2-axis + security review -> docs/reviews/
│       ├── codebase-design/                # Deep module design & interface seams
│       ├── diagnosing-bugs/                # 6-phase hypothesis & instrumentation loop
│       ├── domain-modeling/                # Ubiquitous language, GLOSSARY.md & ADRs
│       ├── drift-audit/                    # Post-merge spec/ADR drift audit (EGM or fallback)
│       ├── grill-with-docs/                # Grilling + inline ADR & glossary capture
│       ├── grilling/                       # Core stateless MCQ design-tree interview primitive
│       ├── handoff/                        # Cross-session portable context serialization
│       ├── harness/                        # In-chat control for Automation Harness (/harness)
│       ├── implement/                      # Single-ticket TDD implementation
│       ├── implement-spec/                 # Concurrent subagent DAG execution
│       ├── improve-codebase-architecture/  # Deepening scan & HTML candidate report
│       ├── pr/                             # High-signal PR generator & blast-radius
│       ├── prototype/                      # Throwaway logic & UI exploration
│       ├── research/                       # Primary-source cited technical discovery
│       ├── retro/                          # Session retrospective & drift audit
│       ├── security-audit/                 # Pre-merge secrets, injection & auth gate
│       ├── spec-review/                    # Goldfish spec gate (EGM or zero-context fallback)
│       ├── tdd/                            # Red-Green-Refactor vertical slice loop
│       ├── to-spec/                        # Spec synthesizer routing to /spec-review gate
│       ├── to-tickets/                     # Spec-to-DAG tracer-bullet decomposition
│       ├── triage/                         # 5-state issue & PR triage engine
│       ├── wayfinder/                      # Epic-scale fog-of-war decision navigation
│       ├── wizard/                         # Interactive bash wizard for manual steps
│       └── writing-for-agents/             # Style guide with anti-glazing & neutrality rules
├── docs/
│   ├── HARNESS.md        # Automation Harness architecture & low-level walkthrough
│   ├── WORKFLOW.md       # Canonical workflow & architecture guide
│   └── identity/         # Visual assets & AEGIS mascot poses
├── scripts/              # Automation Harness CLI (aegis-harness), skill validator & hooks
├── tests/                # Unit tests for Harness and scripts/validate_skills.py
├── AGENTS.md             # Core steering instructions & lane selection
├── CONTRIBUTING.md       # Contribution standards & Definition of Done
├── illustration.md       # Deep technical architecture, matrices & walkthroughs
├── LICENSE               # MIT License
└── README.md             # Repository overview & quick start
```

---

## Adaptive Workflow Lanes

Match workflow rigor to task scope (run `/aegis-router` if unsure):

| Lane | Scope | Path |
| :--- | :--- | :--- |
| **Fast Lane** | Small bug fix or 1–2 files (<1 session) | `/diagnosing-bugs` or `/tdd` → `/code-review` → `/pr` |
| **Standard Lane** | Scoped feature (1–3 tickets) | `/grill-with-docs` → `/to-spec` → `/spec-review` → `/implement` → `/code-review` → `/pr` |
| **Full AEGIS Lane** | Multi-ticket feature, refactor, or epic | `/wayfinder` (optional) → `/grill-with-docs` → `/to-spec` → `/spec-review` → `/to-tickets` → `/implement-spec` → `/code-review` → `/pr` → `/drift-audit` + `/retro` |

```mermaid
flowchart TD
    A["1. Intake & Triage (/triage, /diagnosing-bugs)"] --> B["2. Grilling & Domain Modeling (/grill-with-docs, /prototype, /wayfinder)"]
    B --> C["3. Living Spec Synthesis (/to-spec)"]
    C --> D["4. GOLDFISH GATE: Zero-Context Audit (/spec-review -> EGM or Fallback)"]
    D --> E["5. Spec Defect Resolution (PROPOSE FIX, CONTEST, ESCALATE, DECLINE)"]
    E --> F["6. Tracer-Bullet DAG Decomposition (/to-tickets)"]
    F --> G["7. Concurrent TDD Implementation (/implement-spec, /tdd)"]
    G --> H["8. Two-Axis + Security Review (/code-review, /security-audit)"]
    H --> I["9. Visual Blast-Radius PR (/pr)"]
    I --> J["10. Drift Audit & Environment Tuning (/drift-audit, /retro)"]
```

---

## Core Guidelines & Invariants

<table>
  <tr>
    <td valign="middle">
      <ol>
        <li><strong>Anti-Sycophancy (Anti-Glazing)</strong>: No flattering adjectives (<em>"brilliant"</em>, <em>"great idea"</em>, <em>"perfect"</em>), no conversational apologies, plain-English explanations using <code>GLOSSARY.md</code>, critique first.</li>
        <li><strong>Architectural Neutrality (Rule 13)</strong>: On major architectural forks, present up to 3 defensible options with mechanisms, trade-offs, and failure modes without nudging the human.</li>
        <li><strong>Hard Role Boundaries</strong>: <code>triage-agent</code> never edits production code; <code>researcher</code> never writes files; <code>reviewer</code> writes exclusively to <code>docs/reviews/</code>.</li>
      </ol>
    </td>
    <td width="175" align="center" valign="middle">
      <img src="docs/identity/AEGIS_guard.png" alt="AEGIS Mascot in Guard Stance" width="155">
    </td>
  </tr>
</table>

---

## Specialized Subagent Roster

| Mascot | Subagent | Role | Bound Skills |
| :---: | :--- | :--- | :--- |
| <img src="docs/identity/AEGIS_triage.png" alt="AEGIS Triage Agent" width="200"> | **`triage-agent`** | Pre-Flight & Triage | `triage`, `wizard` |
| <img src="docs/identity/AEGIS_architect.png" alt="AEGIS Architect" width="200"> | **`architect`** | System Architecture | `grill-with-docs`, `domain-modeling`, `codebase-design`, `prototype`, `wayfinder`, `improve-codebase-architecture`, `to-spec`, `to-tickets` |
| <img src="docs/identity/AEGIS_researcher.png" alt="AEGIS Researcher" width="200"> | **`researcher`** | Read-Only Exploration | `research` |
| <img src="docs/identity/AEGIS_implementer.png" alt="AEGIS Implementer" width="200"> | **`implementer`** | TDD Construction & Delivery | `tdd`, `codebase-design`, `pr` |
| <img src="docs/identity/AEGIS_debugger.png" alt="AEGIS Debugger" width="200"> | **`debugger`** | Root-Cause Analysis | `diagnosing-bugs` |
| <img src="docs/identity/AEGIS_guard.png" alt="AEGIS Reviewer" width="200"> | **`reviewer`** | Two-Axis, Security & Spec Gate | `code-review`, `security-audit`, `spec-review`, `drift-audit` |

---

## Quick Start

Choose **Global Machine Installation** to install AEGIS once and configure any project with `/aegis-setup` (zero scripts copied into target repos), or **Per-Project Installation** to make a repository self-contained for teammates.

### 1. Global Machine Installation (Recommended for Multi-Repo Use)

**Give your agent this prompt:**

```text
Install AEGIS globally from https://github.com/Saifallah-star/AEGIS:
1. Clone the repository into a temporary directory.
2. Copy .agents/skills/* into ~/.gemini/antigravity-cli/skills/ and .agents/agents/* into ~/.gemini/antigravity-cli/agents/.
3. Copy scripts/aegis-harness and scripts/aegis_harness/ into ~/.gemini/antigravity-cli/harness/, mark ~/.gemini/antigravity-cli/harness/aegis-harness executable, and symlink ~/.local/bin/aegis-harness -> ~/.gemini/antigravity-cli/harness/aegis-harness (check that ~/.local/bin is on PATH).
4. Delete the temporary clone directory.
```

Then open **any** project repository and run `/aegis-setup`. It configures issue tracking, triage labels, and domain docs, and asks whether you want to enable the optional Automation Harness (`.aegis/harness.json`) without copying any scripts into that project.

<details>
<summary>Manual shell commands (Global Machine Installation)</summary>

```bash
TMP_AEGIS="$(mktemp -d)"
git clone --depth 1 https://github.com/Saifallah-star/AEGIS.git "$TMP_AEGIS"

mkdir -p ~/.gemini/antigravity-cli/skills ~/.gemini/antigravity-cli/agents ~/.gemini/antigravity-cli/harness ~/.local/bin
cp -r "$TMP_AEGIS/.agents/skills/"* ~/.gemini/antigravity-cli/skills/
cp -r "$TMP_AEGIS/.agents/agents/"* ~/.gemini/antigravity-cli/agents/
cp -r "$TMP_AEGIS/scripts/aegis-harness" "$TMP_AEGIS/scripts/aegis_harness" ~/.gemini/antigravity-cli/harness/
chmod +x ~/.gemini/antigravity-cli/harness/aegis-harness
ln -sf ~/.gemini/antigravity-cli/harness/aegis-harness ~/.local/bin/aegis-harness

rm -rf "$TMP_AEGIS"
```

Ensure `~/.local/bin` is on your `PATH`, then run `/aegis-setup` inside any target repository.

</details>

### 2. Per-Project Installation (Self-Contained Repository)

**Give your agent this prompt inside your target repository:**

```text
Install AEGIS locally into this repository from https://github.com/Saifallah-star/AEGIS:
1. Clone the repository into a temporary directory.
2. Copy .agents/skills/ and .agents/agents/ into ./.agents/.
3. Copy scripts/aegis-harness and scripts/aegis_harness/ into ./scripts/ and mark ./scripts/aegis-harness executable.
4. Delete the temporary clone directory.
5. Tell me when ready so I can run /aegis-setup.
```

Then run `/aegis-setup` inside the target project. The Automation Harness stays dormant unless you opt in during `/aegis-setup`; when enabled, operate it from bash (`aegis-harness watch|run|status|stop`) or chat (`/harness watch|run|status|stop`). See [`docs/HARNESS.md`](docs/HARNESS.md).

<details>
<summary>Manual shell commands (Per-Project Installation)</summary>

```bash
TMP_AEGIS="$(mktemp -d)"
git clone --depth 1 https://github.com/Saifallah-star/AEGIS.git "$TMP_AEGIS"

mkdir -p .agents scripts
cp -r "$TMP_AEGIS/.agents/agents" "$TMP_AEGIS/.agents/skills" .agents/
cp -r "$TMP_AEGIS/scripts/aegis-harness" "$TMP_AEGIS/scripts/aegis_harness" scripts/
chmod +x scripts/aegis-harness

rm -rf "$TMP_AEGIS"
```

Then run `/aegis-setup` inside the target repository.

</details>

### 3. Optional: Install Google EGM Plugin

AEGIS works out of the box using built-in zero-context subagent fallbacks, or with Google's Elephant-Goldfish Model plugin:
```bash
agy plugin install https://github.com/google/elephant-goldfish-model
```

---

## Automated Verification & Tests

```bash
# Validate all skills, subagents, tool names, links, anchors, and orphan checks
python3 scripts/validate_skills.py --strict

# Run the automated unit test suite
python3 -m unittest discover -s tests -v

# Re-install git pre-commit hook on a fresh clone
./scripts/install_hooks.sh
```

For full architectural specs, runtime mechanics, permission matrices, and end-to-end walkthroughs, see [`docs/WORKFLOW.md`](docs/WORKFLOW.md), [`docs/HARNESS.md`](docs/HARNESS.md), and [`illustration.md`](illustration.md).

---

## License

This project is licensed under the [MIT License](LICENSE).

<p align="center">
  <img src="docs/identity/AEGIS_welcome.png" alt="AEGIS Mascot Salute" width="110">
</p>
