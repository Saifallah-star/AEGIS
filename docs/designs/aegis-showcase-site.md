# AEGIS Showcase Site Specification

## Problem Statement

Developers evaluating AEGIS currently have to read long markdown documents (`README`, workflow guides, and illustration docs) to understand how its Skills, Subagents, and 3 Adaptive Workflow Lanes fit together. Newcomers who have never used a Skill lack a guided mental model for why AEGIS splits work across isolated Subagents, when to choose each Adaptive Workflow Lane, and how to move from installation to a working session. Existing documentation also lacks interactive visual exploration and clear visual explanations of context-window degradation (Smart Zone vs. Dumb Zone) and the Progressive Disclosure Index budget.

## Solution

Build the **AEGIS Showcase Site**: a six-route static web application (`Overview`, `Workflows & Lanes`, `Skills & Agents`, `Subagent Detail`, `Beginner Guide`, and `Install`) representing the shipped `main` branch of AEGIS. Its navigation and visual architecture follow the precision dark workbench style inspired by `getartcraft.com` / `getartcraft.com/apps/pdfcraft`—featuring a **48px sticky hairline top bar**, a **fixed 60px right-edge interactive scroll-ruler rail** with clickable section transitions, **sticky numbered section eyebrows (`01 / ...`)**, and a **full-viewport floating Subagent mascots hero**—paired with the AEGIS palette (`#121316` obsidian canvas, `#1A212B` surface, `#2B3440` slate card, `#D4A037` gold, `#1F9D8B` teal) and existing mascot illustrations, synchronized automatically at build time from the canonical Skill and Subagent definitions in the repository. It delivers:

- A visual **Overview** featuring a full-viewport floating Subagent mascots stage (hover reveals inverted monospace name tooltip; click opens `/agents/:agentId`) plus a single horizontal three-chart performance row pairing Measured Repo Metrics with explicitly labeled Conceptual Models (Smart Zone vs. Dumb Zone curve, Progressive Disclosure Index token budget, and Single Agent vs. AEGIS gated pipeline).
- Dedicated **Subagent Detail** pages (`/agents/:agentId`) illustrating what each Subagent does, its permissions & declared tools, bound Skills, workflow participation, and a sibling Subagent switcher strip.
- An interactive **Workflows & Lanes** explorer with a lane selector and clickable pipeline stages linking directly to the Skills, Subagents, and Goldfish Gate used at each stage.
- A filterable **Skills & Agents** catalog displaying all build-time synced Skills and Subagents with permission boundaries, bound Skill rosters, and per-Skill index token weight.
- A **Beginner Guide** structured as a "First 10 Minutes" story teaching someone who has never used a Skill the difference between a Skill, a Subagent, and an Adaptive Workflow Lane, backed by two end-to-end walkthroughs and an interactive lane/prompt picker.
- A streamlined **Install** page with copyable Global Machine Installation and Per-Project Installation tabs offering both agent prompts and manual shell commands, plus optional Google EGM Plugin setup.

Design precedes code: all five pages are designed as a single batch in a new Subframe project named `AEGIS` before frontend implementation begins.

### Terms Defined for Cold Readers
- **Google EGM Plugin (`EGM`)**: Google's optional Elephant-Goldfish Model plugin providing `/egm-review` and `/egm-resolve` for zero-context spec audits; AEGIS falls back to a native zero-context `reviewer` Subagent when EGM is absent.
- **Two-axis review**: Parallel code review running two independent zero-context checks—(1) Standards & Security and (2) Spec & AST Drift—before merge.
- **TDD**: Test-Driven Development (red-green-refactor loop).
- **Compaction**: Summarizing conversation history via `/compact` before a context window crosses into the Dumb Zone.
- **ADR**: Architectural Decision Record stored under `docs/adr/`.
- **Subframe**: Visual UI design tool that exports React and Tailwind components.

## User Stories

### First-Time Visitors & Evaluation (Overview)
1. As a first-time visitor, I want to immediately see what AEGIS is and what problem it solves on the Overview page, so that I can decide whether to adopt it within seconds.
2. As a developer evaluating agent frameworks, I want to see the build-time synced repository counts (Skills, Subagents, 3 Adaptive Workflow Lanes) drawn from the shipped `main` branch, so that I can trust the site reflects what actually ships.
3. As a developer curious about agent reliability, I want to view the Smart Zone vs. Dumb Zone curve comparing a single monolithic chat agent against Subagent splitting around the ~40% context-window threshold, so that I understand why splitting work preserves reasoning fidelity.
4. As a skeptical engineer, I want every performance chart to carry an explicit Evidence Label (`Measured Repo Metric` or `Conceptual Model`), so that I can distinguish verified repository data from illustrative dynamics.
5. As a developer evaluating context overhead, I want to see the measured Progressive Disclosure Index token footprint (~1,200 tokens, under 1% of a 128k context window) contrasted against loading all Skill bodies upfront (~29,200 tokens), so that I understand how AEGIS avoids context bloat.
6. As an engineering lead, I want to compare a single ungated agent against the AEGIS gated pipeline (grilling, Goldfish Gate, TDD, and two-axis review), so that I can understand how early defect capture reduces rework and spec/code drift.
7. As a desktop visitor, I want all three performance charts displayed side by side on a single horizontal row on the Overview page, so that I can compare context economics, token budget, and quality gates at a glance.
8. As a tablet or mobile visitor, I want the three-chart row to reflow cleanly with readable labels and interactive legends, so that charts remain legible on narrower viewports.
9. As an evaluator, I want to jump from the Overview performance section to a deeper explanation on the Workflows & Lanes page, so that I can trace how each mechanism works in practice.

### Workflows & Adaptive Workflow Lanes
10. As a developer planning a task, I want an interactive lane selector switching between Fast Lane, Standard Lane, and Full AEGIS Lane, so that I can see when to use each Adaptive Workflow Lane based on task scope and risk.
11. As a developer inspecting a lane, I want to click any stage in its pipeline diagram to inspect the stage's purpose, invoked Skills, assigned Subagent, artifacts produced, and exit criterion, so that I can understand how workflows connect end to end.
12. As a developer concerned about safety and bias, I want the Goldfish Gate stage highlighted with an explanation of zero-context review (and both EGM and native fallback paths), so that I understand how AEGIS prevents confirmation bias during spec and code reviews.
13. As a developer reading pipeline details, I want direct links from each stage to the corresponding Skill and Subagent cards on the Skills & Agents page, so that I can inspect full tool boundaries and relationships without hunting.

### Skills & Agents Catalog
14. As a developer exploring capabilities, I want to browse all build-time synced Skills as structured cards displaying name, concise description, estimated index token weight, and owning Subagent(s) (or `Direct / Orchestrator` for unbound core Skills), so that I can discover the right Skill for a task.
15. As a developer narrowing down Skills, I want to filter Skills by workflow category or owning Subagent and search by keyword, so that I can quickly locate relevant slash commands.
16. As a developer inspecting Subagents, I want to view all Subagents alongside their mascot artwork, role summary, explicit read-only vs. write-capable tool permissions, and bound Skill roster, so that I understand each Subagent's blast radius.
17. As a security-conscious engineer, I want read-only Subagents visually distinguished from write-capable Subagents (including flagging report-only writers like `reviewer` clearly), so that I can verify least-privilege boundaries at a glance.
18. As a developer moving from browsing to action, I want to copy a Skill's slash-command invocation directly from its card, so that I can paste it straight into my agent session.

### Beginner Guide ("First 10 Minutes")
19. As a beginner who has never used a Skill, I want a plain-English explanation contrasting a Skill, a Subagent, and an Adaptive Workflow Lane using everyday analogies, so that I grasp the core model without jargon.
20. As a beginner, I want two concrete end-to-end walkthroughs (one small bug in Fast Lane and one scoped feature in Standard Lane) showing exact prompts, handoffs, and outputs, so that I can see what a real AEGIS session looks like.
21. As a beginner unsure where to start, I want an interactive lane and prompt picker where I choose my task scope, requirement clarity, and risk level to receive the recommended Adaptive Workflow Lane and a copyable starter prompt, so that I can run my first AEGIS workflow confidently.

### Installation
22. As a developer working across multiple repositories, I want a Global Machine Installation tab with both a copyable agent prompt and collapsible manual shell commands, so that I can install AEGIS once and run `/aegis-setup` in any project.
23. As a maintainer making a repository self-contained for teammates, I want a Per-Project Installation tab with both a copyable agent prompt and collapsible manual shell commands, so that I can vendor AEGIS directly into a repo.
24. As a developer considering optional tooling, I want a clear section explaining the optional Google EGM Plugin and reassuring me that AEGIS works out of the box with zero-context Subagent fallbacks, so that I do not hit unnecessary setup blockers.

### Maintainability, Sync & Deployment
25. As a repository maintainer, I want the site's Skill and Subagent catalog, counts, tool permissions, bound Skill rosters, and Progressive Disclosure Index token weights generated automatically at build time from the repository's canonical markdown definitions, so that adding or editing a Skill never causes silent documentation drift.
26. As a repository maintainer, I want the build to fail fast if a Skill or Subagent definition is malformed, contains duplicate IDs, declares an unknown tool, or references a nonexistent Skill, so that broken catalog data is never deployed to production.
27. As a repository maintainer, I want the built site deployed automatically to GitHub Pages when changes land on `main` (including edits to `.agents/`, mascot assets, `README.md`, or `website/`), with working deep links and static assets under `/AEGIS/`, so that visitors can bookmark or refresh any of the five pages reliably.
28. As a user navigating across all five pages, I want persistent top-level navigation with active-page highlighting, responsive mobile menu behavior, and keyboard-accessible controls, so that I can move fluidly across the site on any device.

## Implementation Decisions

### Architectural Foundation (per ADR 0001 & ADR 0002)
- **Repository placement & stack**: Per ADR 0001, the AEGIS Showcase Site lives inside this repository under `website/` using Vite, React, TypeScript, React Router, Tailwind CSS, and Recharts, exported from Subframe React components and compiled to static assets with no backend server, database, or runtime API.
- **Design-first Subframe gate**: Before frontend code tickets are implemented, create a new Subframe project named `AEGIS` and design all five pages (`Overview`, `Workflows & Lanes`, `Skills & Agents`, `Beginner Guide`, `Install`) in one batch using the dark visual tokens and existing mascot assets. Subframe exports are adapted into presentation components accepting typed props from generated and curated data modules (never static mock arrays).
- **Scope boundary**: Represent strictly the shipped `main` branch. Unmerged branch or pull-request features (Automation Harness, `/harness`, Telegram Bridge) must not appear on the site.
- **Hosting & CI/CD**: Automated GitHub Pages deployment via GitHub Actions on pushes to `main` touching `website/**`, `.agents/**`, `docs/identity/**`, `scripts/generate_website_catalog.py`, `scripts/validate_skills.py`, `README.md`, or the workflow file itself. Pull requests run generation, tests, and production build checks without deploying. Workflow permissions are scoped to `contents: read`, `pages: write`, `id-token: write`, with a `pages` concurrency group.
- **Base path & SPA fallback**: Configure Vite `base: "/AEGIS/"`. Copy the built `index.html` to `404.html` during build so direct links and refreshes on any route render cleanly through React Router (trade-off: GitHub Pages serves an HTTP 404 header on deep links while the client router renders the intended route immediately).

### Build-Time Catalog Generator Module
- **Runtime & placement**: Implemented in Python 3 reusing PyYAML and `estimate_token_count` from `scripts/validate_skills.py` at `scripts/generate_website_catalog.py`. Reads `.agents/skills/*/SKILL.md` and `.agents/agents/*/agent.md` and writes a gitignored build artifact at `website/src/generated/catalog.json` (regenerated during every local dev/build and CI run to avoid noisy git diffs).
- **Frontmatter schema & validation**:
  - Skills require YAML frontmatter with non-empty string fields `name` and `description`.
  - Subagents require YAML frontmatter with non-empty string fields `name` and `description`, plus YAML lists `tools` (non-empty strings) and `skills` (strings formatted as `skills/<skill-id>`).
  - Fail fast (non-zero exit naming file and field) on missing/invalid YAML, missing required fields, duplicate Skill or Subagent IDs, empty `tools`, dangling `skills/<skill-id>` references, or unknown tool names.
- **Tool-to-permission classification (fail-closed)**:
  - `read-only`: all declared tools are within `{read_file, search_web, run_command}` (no file-mutating tools; UI notes sandboxed `run_command` when present, e.g., `researcher`).
  - `write-capable`: declares `write_file` and/or `edit_file` (UI adds a secondary `Report-only` annotation when `write_file` is present without `edit_file`, e.g., `reviewer`).
  - Known orchestration tool `invoke_subagent` does not by itself elevate permission tier. Any tool outside `{read_file, search_web, run_command, write_file, edit_file, invoke_subagent}` fails the build until explicitly classified.
- **Token estimation contract**:
  - Reuse `estimate_token_count(text)` from `scripts/validate_skills.py`: `int((words * 1.3 + chars / 4.0) / 2)`.
  - `indexTokens`: computed on each Skill's trimmed `description` string (currently totals `1,200` across the shipped `main` branch, matching `validate_skills.py` output).
  - `fullTokens`: computed on each Skill's full trimmed `SKILL.md` text (currently totals `29,213` — `24.3x` larger than the index).
  - Reference context window for the "<1%" summary is explicitly defined and labeled as `128,000` tokens (`0.94%` at `1,200` tokens).
- **Unbound Skills**: Skills absent from all Subagent `skills` rosters (currently core orchestrator/workflow skills such as `aegis-router`, `aegis-setup`, `grilling`, `handoff`, `implement`, `implement-spec`, `retro`, `writing-for-agents`) emit `subagents: []` and render with a `Direct / Orchestrator` label rather than appearing orphaned or broken.
- **Static cross-validation**: The generator also verifies that any Skill or Subagent IDs referenced in curated lane definitions (`website/src/data/lanes.json`) exist in the generated catalog, failing the build on stale IDs.

### Canonical Routes & Deep-Link Contract
- `/` — `Overview`
- `/workflows` — `Workflows & Lanes`
- `/catalog` — `Skills & Agents` (default tab: `Skills`, secondary tab: `Subagents`)
  - Supported query parameters: `tab=skills|agents`, `category=<slug>`, `subagent=<id>|direct`, `q=<keyword>`
  - Supported hash fragment: `#<skill-id>` or `#<agent-id>` to scroll/highlight the target card.
- `/agents/:agentId` — `Subagent Detail` (reached by clicking any floating mascot on `Overview`, any Subagent card on `/catalog`, or any assigned Subagent link on `/workflows`; shows `01 / <Agent Name>`, `02 / Permissions & Tools`, `03 / Bound Skills`, `04 / Workflow Participation`, and `05 / The Roster`).
- `/guide` — `Beginner Guide`
- `/install` — `Install` (optional `mode=global|local` query parameter)

### Curated Data Modules (`website/src/data/`)
- **Categories mapping**: Deterministic mapping of Skills into 5 display categories (`Intake & Routing`, `Design & Specs`, `Build & Debug`, `Review & Quality`, `Meta & Docs`), with an automatic `General` fallback for newly added unmapped Skills so new Skills appear immediately without breaking the build.
- **Adaptive Workflow Lanes (`lanes.json`)**: Structured definitions for `Fast Lane`, `Standard Lane`, and `Full AEGIS Lane` (scope criteria, typical effort, when to use / avoid, ordered stages with purpose, inputs/artifacts, assigned Subagent ID, invoked Skill IDs, exit criterion, and `goldfishGate: boolean`).
- **Interactive Lane & Prompt Picker**: Deterministic rule table mapping three enums:
  - Scope: `Small (1–2 files)` | `Medium (feature / 1–3 tickets)` | `Large (multi-module / epic)`
  - Clarity: `Clear` | `Ambiguous`
  - Risk: `Low` | `High`
  - Rule precedence: `Large` or `High`+`Medium` → `Full AEGIS Lane`; `Small` + `Clear` + `Low` → `Fast Lane`; all remaining combinations → `Standard Lane`. Each output displays a plain-English rationale and a copyable starter prompt containing the exact slash commands for that lane.
- **Mascot asset mapping**: Source artwork copied/imported from `docs/identity/`: `AEGIS_triage.png` (`triage-agent`), `AEGIS_architect.png` (`architect`), `AEGIS_researcher.png` (`researcher`), `AEGIS_implementer.png` (`implementer`), `AEGIS_debugger.png` (`debugger`), `AEGIS_guard.png` (`reviewer`), plus hero art (`AEGIS_welcome.png` / `Full_AEGIS.png`). Unknown future Subagents fall back to `AEGIS.png`.
- **Install instructions**: Authored to match the `## Quick Start` section of `README.md` on `main` (Global Machine Installation and Per-Project Installation, each with agent prompt + collapsible manual shell commands, plus optional Google EGM Plugin). Verified by an automated parity test checking that required commands match `README.md` and contain zero unmerged PR identifiers.

### Navigation, Workbench Chrome & Six-Route Modules
- **ArtCraft-style Navigation & Visual Workbench System**:
  - **Sticky 48px hairline top bar**: `border-b` with `border-r` brand cell and uppercase monospace `.hud-label` navigation links (`0.6875rem`, `letter-spacing: 0.15em`) that invert (`bg-invert / text-invert`) on hover and active state; collapses to a drawer trigger on mobile.
  - **Right-edge interactive scroll-ruler rail (`PageRulerRail`, desktop `>=1024px`)**: Fixed `60px`-wide precision tick ruler on the right viewport edge (`0%`–`100%`, minor ticks every `1%`, numbered major ticks every `5%`), live scroll playhead, hover ghost cursor, click-and-drag scroll scrubbing (`cursor-crosshair`), and interactive section links (`aria-label="Sections"`) that transition from a compact bottom-right queue → active vertical word riding beside the rail → compact top-right passed stack with subtle `backdrop-filter: blur(9px)` pools. Reserves a `60px` right content gutter on desktop and hides cleanly on mobile.
  - **Sticky numbered section eyebrows**: `01 / Section Name` (left) + concise metadata (right) pinned beneath the top bar (`sticky top-12 z-30 border-y backdrop-blur-md`) framing architectural `gap-px` grids.
- **Shared shell**: Uses the hairline top bar, desktop `PageRulerRail`, and minimal hairline footer with MIT license and repository links across all six routes.
- **Overview (`/`)**:
  - **Full-viewport Floating Subagent Mascots Hero**: Centered bold `AEGIS` wordmark layered over the 6 real `docs/identity/AEGIS_*.png` mascots gently floating/orbiting in depth (disabled cleanly under `prefers-reduced-motion`). Hovering any mascot reveals an inverted `.hud-label` tooltip displaying the Subagent's name; clicking navigates directly to `/agents/:agentId`. Includes primary CTAs (`Start Beginner Guide`, `Install AEGIS`) and build-time synced stat strip (`Skills`, `Subagents`, `3 Adaptive Workflow Lanes`, `indexTokenTotal` vs `128k` context).
  - **Three-chart horizontal performance row** (`>=1200px`: 3 equal columns; `768px–1199px`: 2 columns with Chart 1 spanning top row so charts remain readable; `<768px`: single-column stack). Every chart displays an explicit `Evidence Label` badge per ADR 0002:
    1. **Smart Zone vs. Dumb Zone Curve** (`Conceptual Model`): Dual-series smooth line chart plotting qualitative Reasoning Fidelity (`Low → High`, no fabricated numeric percentages) against Context Window Utilization (`0% → 100%`) with a vertical threshold line at `~40%` dividing **Smart Zone** and **Dumb Zone**. Compares `Single Chat Agent` (climbs monotonically into the Dumb Zone) against `AEGIS Subagent Splitting` (periodic resets back into the Smart Zone). Caption explicitly labels it an illustrative conceptual model.
    2. **Progressive Disclosure Index Token Budget** (`Measured Repo Metric`): Horizontal bar comparison contrasting generated `indexTokenTotal` (`~1,200` tokens, `0.94%` of `128k` context) against `fullBodyTokenTotal` (`~29,213` tokens) with an exact `24.3× smaller` callout and visible minimum bar width / direct numeric labels so the smaller bar remains legible.
    3. **Single Agent vs. AEGIS Gated Pipeline** (`Conceptual Model`): Grouped vertical bar chart across six workflow stages (`Intake`, `Design`, `Spec Gate`, `Build`, `Review`, `Merge`) plotting qualitative Rework / Defect Exposure (`Low → High`, no fabricated percentages) for `Ungated Single Agent` versus `AEGIS Gated Pipeline`.
  - Feature strip linking directly to `/workflows`, `/catalog`, and `/guide`.
- **Workflows & Lanes (`/workflows`)**: Interactive Lane Selector (`Fast Lane`, `Standard Lane`, `Full AEGIS Lane`), clickable ordered stage diagram highlighting `Goldfish Gate` stages (with EGM + native fallback explanation), inline stage detail panel with deep links into `/catalog`, and context-hygiene link back to Overview's charts.
- **Skills & Agents (`/catalog`)**: Tabbed view (`Skills` default, `Subagents` second, synced via `?tab=`). Skills tab offers keyword search, category filter chips, Subagent dropdown (including `Direct / Orchestrator`), empty-state reset button, and cards with copyable slash command + index token badge + owner chips. Subagents tab shows mascot cards with permission tier badges, declared tool chips, clickable bound Skill chips, and a compact tool-permission matrix across all Subagents.
- **Beginner Guide (`/guide`)**: "First 10 Minutes" plain-English mental model (`Skill` vs `Subagent` vs `Adaptive Workflow Lane`), two step-by-step walkthrough timelines (Fast Lane bug fix + Standard Lane feature with Goldfish Gate), and the Interactive Lane & Prompt Picker.
- **Install (`/install`)**: Tabbed Global Machine Installation and Per-Project Installation views showing copyable agent prompt first and collapsible manual shell commands second, optional Google EGM Plugin note (emphasizing out-of-the-box fallback), and `/aegis-setup` + validation command checklist.

### Visual & Accessibility Tokens
- **Palette (Soft Flat Warm-Neutral Graphite + Single Functional Accent)**:
  - Canvas `#121316`, Recessed Well `#0E0F12`, Surface `#16171B`, Elevated / Active Surface `#1C1D22`
  - Hairline Borders: `rgba(220, 220, 216, 0.11)` (default) and `rgba(220, 220, 216, 0.22)` (strong/outline)
  - Primary Text `#DCDCD8` (soft warm off-white to minimize eye glare), Secondary Text `rgba(220, 220, 216, 0.78)`, Muted Text `rgba(220, 220, 216, 0.58)`, Faint Labels `rgba(220, 220, 216, 0.36)`, Secondary Chart Series `#686A70`, Primary Action Pill (`#DCDCD8` bg / `#121316` fg)
  - Functional Muted Cyan `#4FA8A8` (~5% UI budget): active TopNav `2px` bottom underline, `3px` solid top bar on selected cards (no perimeter colored borders), `2px` solid right-to-left top hover sweep, AEGIS chart series, active graph node ring, scroll ruler playhead, and keyboard focus outlines. Brand gold lives exclusively inside the AEGIS logo and mascot artwork.
- **Geometry & layout**: Strict `0px` sharp corners (`rounded-none`) across cards, buttons, badges, inputs, and chart frames, paired with flush `gap-px` hairline-divided grids and a framed `76px` right-edge scroll-ruler rail.
- **Typography & contrast**: `Plus Jakarta Sans` (`font-medium` editorial headings with tight tracking), `Instrument Serif` italic accents, `Inter` body text, and `IBM Plex Mono` for commands, eyebrows, and token figures.
- **Copy interaction**: Copy buttons use `navigator.clipboard.writeText` and show `Copied` confirmation for `2000ms`; on failure, select the target text element and display a concise `Press Ctrl/Cmd+C to copy` hint.
- **Keyboard & ARIA**: All tabs (`role="tab"`, `aria-selected`), accordions (`aria-expanded`), mobile menu, filters, and pipeline nodes support `Tab`, `Enter`/`Space`, and clear focus rings.

### Data Contract (`website/src/generated/catalog.json`)
- Root object: `totals` (`skillCount`, `subagentCount`, `indexTokenTotal`, `fullBodyTokenTotal`, `referenceContextWindow: 128000`), `skills[]` (`id`, `name`, `description`, `command`, `indexTokens`, `fullTokens`, `category`, `subagents[]`), and `subagents[]` (`id`, `name`, `roleSummary`, `tools[]`, `permissionTier: "read-only" | "write-capable"`, `reportOnlyWriter: boolean`, `boundSkills[]`, `mascotAsset`).
- Note: `laneCount` is derived from `website/src/data/lanes.json` rather than stored in the `.agents/` generator payload, and `bodyPreview` / `generatedAt` are omitted to keep the payload minimal and deterministic.

## Testing Decisions

A good test verifies observable external behavior—generated data contracts, rendered UI interactions, accessibility attributes, and built static assets—without asserting on internal React state names or CSS class strings.

Three primary, high-level test seams cover the feature:

1. **Build-Time Catalog Generator Contract Seam (Python `unittest`)**
   - Tests `scripts/generate_website_catalog.py` against both the real repository (dynamic directory-count parity, zero hardcoded `26`/`6` assertions) and synthetic fixture directories.
   - Verifies: token totals match `scripts/validate_skills.py`'s `estimate_token_count`, tool-to-permission classification (including fail-closed rejection of unknown tools and `reportOnlyWriter` detection), reverse Subagent-to-Skill bindings, `subagents: []` handling for unbound core Skills, duplicate ID / dangling reference / stale lane ID rejection, and README Install-command parity.
   - Prior art: matches existing `tests/test_validate_skills.py` style.

2. **Frontend Behavioral & Interaction Seam (Vitest + React Testing Library)**
   - Renders each of the five pages with representative catalog data and exercises user flows via accessible roles, labels, and text:
     - Overview renders build-time totals, all three charts in the row container, and explicit `Evidence Label` badges (`Measured Repo Metric` / `Conceptual Model`).
     - Workflows & Lanes switches between all three lanes; clicking a stage updates the detail panel and renders working `/catalog` deep links.
     - Skills & Agents switches `Skills`/`Subagents` tabs, honors query/hash deep links, filters by keyword/category/Subagent (including `Direct / Orchestrator`), resets from empty state, distinguishes `read-only` vs `write-capable` badges, and shows `Copied` + clipboard-failure fallback.
     - Beginner Guide renders both walkthroughs and verifies every combination of Scope/Clarity/Risk in the Interactive Lane & Prompt Picker.
     - Install toggles Global vs Per-Project tabs, expands manual shell commands, copies prompts, and contains zero unmerged PR references.
     - Keyboard/ARIA checks verify tab selection, accordion `aria-expanded`, and focusable controls.

3. **Production Build & Static Asset Integrity Seam**
   - Runs full CI pipeline (`generate_website_catalog.py` → `tsc --noEmit` → `vite build` with `base: "/AEGIS/"` → `404.html` copy).
   - Verifies: zero build/type errors, `404.html` exists, all referenced mascot assets exist in output under `/AEGIS/` with reasonable bundled sizes (flagging unoptimized >1.5 MB files if any), and emitted output contains zero references to unmerged PR features (`aegis-harness`, `harness.json`, `telegram-bridge`).

## Out of Scope

- Unmerged pull-request or branch features (Automation Harness, `/harness`, Telegram Bridge).
- Running live empirical A/B LLM benchmarks or claiming measured speed/bug-reduction percentages.
- Backend APIs, user accounts, databases, analytics tracking, or server-side search.
- Light-mode theme toggle or multi-language localization.
- Interactive drag-and-drop or zoom/pan node-graph canvas libraries.
- Executing agent slash commands inside the browser.

## Further Notes

- **Subframe Design Gate**: All five pages are designed in one batch in a new Subframe project named `AEGIS` before implementing frontend tickets.
- **ADR & Glossary Alignment**: Governed by `docs/adr/0001-website-in-monorepo-with-build-time-agent-sync.md`, `docs/adr/0002-evidence-labeled-performance-charts.md`, and `GLOSSARY.md`.
- **Issue Tracker Readiness**: `docs/agents/issue-tracker.md` is not yet configured in this repository; `/aegis-setup` can be run if automated tracker conventions are desired. This spec is now ready to be published to GitHub Issues with the `ready-for-agent` label and decomposed via `/to-tickets` (or to start the Subframe 5-page design batch).
