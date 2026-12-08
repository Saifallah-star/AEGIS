# AEGIS : Autonomous Engineering Guidance & Intelligence System

A protective layer for autonomous engineering: specifications, quality gates, security audits, adversarial reviews, and verification — built for **Google Antigravity (`agy`) and Gemini CLI**.

<p align="center">
  <img src="docs/identity/ADD.png" alt="Agentic-Driven Development overview" width="300">
</p>

This repository combines two complementary engineering methodologies:
- [**Matt Pocock End-to-End Execution Framework**](https://github.com/mattpocock/skills): Deep modules, test-driven development (TDD), tracer-bullet ticket DAGs, isolated concurrent execution, and two-axis code reviews.
- [**Google Elephant-Goldfish Model (EGM)**](https://github.com/google/elephant-goldfish-model): Spec-first design with a strict No-Code elephant session, zero-context Goldfish adversarial reviews (`/egm-review` with built-in native fallback), evidence-backed triage (`/egm-resolve`), and post-merge AST drift detection (`/egm-drift-report`).

---

## Repository Purpose

1. **Curated Skills Catalog**: 24 modular Antigravity skills under [`.agents/skills/`](.agents/skills/), covering intake, grilling, domain modeling, prototyping, specs, ticket DAGs, TDD, security auditing, two-axis reviews, and retrospectives.
2. **Specialized Subagent Roster**: 6 autonomous subagents (`triage-agent`, `architect`, `researcher`, `implementer`, `debugger`, `reviewer`) under [`.agents/agents/`](.agents/agents/) using native Antigravity CLI tools and explicit write boundaries.
3. **Adaptive Workflow Lanes**: Right-sized Fast, Standard, and Full AEGIS lanes documented in [`docs/WORKFLOW.md`](docs/WORKFLOW.md).
4. **Deep Technical Runbook**: Runtime mechanics, subagent permission matrices, artifact flow maps, and operational walkthroughs in [`illustration.md`](illustration.md).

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
│   │   └── reviewer/     # 2-axis review (Standards + Security & Spec/AST drift)
│   └── skills/           # 24 Antigravity engineering skills
│       ├── aegis-router/                   # Adaptive workflow lane & skill router
│       ├── aegis-setup/                    # Issue tracker, triage & domain doc setup
│       ├── code-review/                    # 2-axis + security review -> docs/reviews/
│       ├── codebase-design/                # Deep module design & interface seams
│       ├── diagnosing-bugs/                # 6-phase hypothesis & instrumentation loop
│       ├── domain-modeling/                # Ubiquitous language, GLOSSARY.md & ADRs
│       ├── grill-with-docs/                # Grilling + inline ADR & glossary capture
│       ├── grilling/                       # Core stateless design-tree interview primitive
│       ├── handoff/                        # Cross-session portable context serialization
│       ├── implement/                      # Single-ticket TDD implementation
│       ├── implement-spec/                 # Concurrent subagent DAG execution
│       ├── improve-codebase-architecture/  # Deepening scan & HTML candidate report
│       ├── pr/                             # High-signal PR generator & blast-radius
│       ├── prototype/                      # Throwaway logic & UI exploration
│       ├── research/                       # Primary-source cited technical discovery
│       ├── retro/                          # Session retrospective & drift audit
│       ├── security-audit/                 # Pre-merge secrets, injection & auth gate
│       ├── tdd/                            # Red-Green-Refactor vertical slice loop
│       ├── to-spec/                        # Spec synthesizer with Goldfish gate + fallback
│       ├── to-tickets/                     # Spec-to-DAG tracer-bullet decomposition
│       ├── triage/                         # 5-state issue & PR triage engine
│       ├── wayfinder/                      # Epic-scale fog-of-war decision navigation
│       ├── wizard/                         # Interactive bash wizard for manual steps
│       └── writing-for-agents/             # Style guide with anti-glazing & neutrality rules
├── docs/
│   ├── WORKFLOW.md       # Canonical workflow & architecture guide
│   └── identity/         # Visual assets
├── scripts/              # Skill/agent/doc validator & git hook installer
├── tests/                # Unit tests for scripts/validate_skills.py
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
| **Standard Lane** | Scoped feature (1–3 tickets) | `/grill-with-docs` → `/to-spec` → Goldfish Gate → `/implement` → `/code-review` → `/pr` |
| **Full AEGIS Lane** | Multi-ticket feature, refactor, or epic | `/wayfinder` (optional) → `/grill-with-docs` → `/to-spec` → Goldfish Gate → `/to-tickets` → `/implement-spec` → `/code-review` → `/pr` → `/egm-drift-report` + `/retro` |

```mermaid
flowchart TD
    A["1. Intake & Triage (/triage, /diagnosing-bugs)"] --> B["2. Grilling & Domain Modeling (/grill-with-docs, /prototype, /wayfinder)"]
    B --> C["3. Living Spec Synthesis (/to-spec)"]
    C --> D["4. GOLDFISH GATE: Zero-Context Audit (/egm-review or Fallback)"]
    D --> E["5. Spec Defect Resolution (/egm-resolve: FIX, CONTEST, ESCALATE)"]
    E --> F["6. Tracer-Bullet DAG Decomposition (/to-tickets)"]
    F --> G["7. Concurrent TDD Implementation (/implement-spec, /tdd)"]
    G --> H["8. Two-Axis + Security Review (/code-review, /security-audit)"]
    H --> I["9. Visual Blast-Radius PR (/pr)"]
    I --> J["10. Drift Audit & Environment Tuning (/egm-drift-report, /retro)"]
```

---

## Core Guidelines & Invariants

1. **Anti-Sycophancy (Anti-Glazing)**: No flattering adjectives (*"brilliant"*, *"great idea"*, *"perfect"*), no conversational apologies, plain-English explanations using `GLOSSARY.md`, critique first.
2. **Architectural Neutrality (Rule 13)**: On major architectural forks, present up to 3 defensible options with mechanisms, trade-offs, and failure modes without nudging the human.
3. **Hard Role Boundaries**: `triage-agent` never edits production code; `researcher` never writes files; `reviewer` writes exclusively to `docs/reviews/`.

---

## Specialized Subagent Roster

| Subagent | Role | Bound Skills |
| :--- | :--- | :--- |
| **`triage-agent`** | Pre-Flight & Triage | `triage`, `wizard` |
| **`architect`** | System Architecture | `grill-with-docs`, `domain-modeling`, `codebase-design`, `prototype`, `wayfinder`, `improve-codebase-architecture`, `to-spec`, `to-tickets` |
| **`researcher`** | Read-Only Exploration | `research` |
| **`implementer`** | TDD Construction & Delivery | `tdd`, `codebase-design`, `pr` |
| **`debugger`** | Root-Cause Analysis | `diagnosing-bugs` |
| **`reviewer`** | Two-Axis + Security Gate | `code-review`, `security-audit` |

---

## Quick Start

### 1. Optional: Install Google EGM Plugin
AEGIS works out of the box using built-in zero-context subagent fallbacks, or with Google's Elephant-Goldfish Model plugin:
```bash
agy plugin install https://github.com/google/elephant-goldfish-model
```

### 2. Copy into a Target Repository
```bash
mkdir -p /path/to/your/project/.agents
cp -r .agents/agents .agents/skills /path/to/your/project/.agents/
```
Then run `/aegis-setup` in the target project to configure issue tracking, triage labels, and domain doc layout.

### 3. Global Machine Installation
```bash
mkdir -p ~/.gemini/antigravity-cli/skills ~/.gemini/antigravity-cli/agents
cp -r .agents/skills/* ~/.gemini/antigravity-cli/skills/
cp -r .agents/agents/* ~/.gemini/antigravity-cli/agents/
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

For full architectural specs, runtime mechanics, permission matrices, and end-to-end walkthroughs, see [`docs/WORKFLOW.md`](docs/WORKFLOW.md) and [`illustration.md`](illustration.md).

---

## License

This project is licensed under the [MIT License](LICENSE).
