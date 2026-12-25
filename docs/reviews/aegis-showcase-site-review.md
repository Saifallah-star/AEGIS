# Code Review Report: AEGIS Showcase Site (`main...HEAD`)

- **Date**: 2026-12-25
- **Branch / Target**: `feat/aegis-showcase-site` (`#13`, `#14`–`#21`)
- **Base Ref**: `main` (`38118a8b37ed6293ff05ec34055028c06a39b02d`)
- **HEAD**: `954a939326f696cd29a51b25a1593440a0d2aa7d`
- **Spec Sources**: `docs/designs/aegis-showcase-site.md`, `GLOSSARY.md`, `docs/adr/0001-website-in-monorepo-with-build-time-agent-sync.md`, `docs/adr/0002-evidence-labeled-performance-charts.md`
- **Gate Verdict**: **`REQUEST_CHANGES`**

## Executive Summary

- **Standards & Security Findings**: 9 total (0 Blocker, 3 Major, 6 Nit) + 4 Fowler smell notes
- **Spec & AST Drift Findings**: 14 total (1 Blocker, 7 Major, 6 Nit)
- **Worst Standards/Security Finding**: Over-scoped top-level GitHub Actions permissions (`pages: write`, `id-token: write`) and unpinned Actions/`pyyaml` in `.github/workflows/deploy-website.yml`, plus 7.13 MiB of duplicate PNGs with a `docs/identity/**` stale-sync trap.
- **Worst Spec Finding**: `scripts/verify_website_build.py:27` sets `ASSET_SIZE_WARN_BYTES = 2 * 1024 * 1024`, silently masking `website/public/mascots/AEGIS.png` (`1,652,911` bytes, >1.5 MB) despite the spec requiring >1.5 MB flagging.

Two-axis independent audits were executed in parallel by zero-context `reviewer` subagents following `.agents/skills/code-review/SKILL.md` and `.agents/skills/security-audit/SKILL.md`. Line numbers and tool outputs were verified directly against the working tree.

---

## Axis 1: Standards & Security Review

No secrets, hardcoded credentials, `dangerouslySetInnerHTML`, `eval`, `shell=True`, `javascript:` hrefs, unsafe YAML loads (`validate_skills.py` uses `yaml.safe_load`), missing `rel="noopener noreferrer"` (all 3 `target="_blank"` anchors include it), or `github.event.*` script injections were found. `.editorconfig` rules (LF, final newline, trailing whitespace, indentation) pass on changed non-lockfile text files. All 6 `plugin` occurrences in `website/src/` refer to Google's optional EGM plugin rather than AEGIS Skills.

### Security & Asset Findings

1. **`[MAJOR]` [Standards / Security] Over-scoped workflow-level GitHub Actions permissions**
   - File: [deploy-website.yml](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/.github/workflows/deploy-website.yml#L29-L32)
   - Code: `permissions:` grants `contents: read`, `pages: write`, and `id-token: write` at workflow scope.
   - Failure scenario: The `build` job executes untrusted/PR build code (`pull_request` trigger) with `pages: write` and `id-token: write` tokens instead of confining write/OIDC permissions to `deploy`.
   - Fix: Set top-level `permissions: { contents: read }` and move `pages: write` and `id-token: write` onto `jobs.deploy.permissions`.

2. **`[MAJOR]` [Standards / Security] Unpinned third-party GitHub Actions and Python dependency**
   - File: [deploy-website.yml](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/.github/workflows/deploy-website.yml#L43-L94)
   - Code: `actions/checkout@v4` (L43), `actions/setup-python@v5` (L46), `python3 -m pip install --upgrade pip pyyaml` (L51), `actions/setup-node@v4` (L54), `actions/upload-pages-artifact@v3` (L80), `actions/deploy-pages@v4` (L94).
   - Failure scenario: Mutable major version tags and unpinned `pyyaml`/`pip` expose CI and GitHub Pages deploys to upstream tag hijack or silent breaking upgrades.
   - Fix: Pin all Actions to full 40-character commit SHAs (with `# vX` comments) and pin `pyyaml==<version>` (or a hashed `requirements.txt`).

3. **`[MAJOR]` [Standards] Byte-identical duplicate PNGs (7.13 MiB), unused asset, and `docs/identity/**` stale-sync trap**
   - Files: `website/public/mascots/*.png` (8 files, 7.13 MiB total; `AEGIS.png` is `1,652,911` bytes / 1.58 MiB, also used as 24px navbar icon and favicon), [verify_website_build.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/verify_website_build.py#L27), [deploy-website.yml](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/.github/workflows/deploy-website.yml#L8-L21)
   - Failure scenario: All 8 PNGs are byte-identical duplicates of `docs/identity/*.png`. `AEGIS_welcome.png` (793,514 bytes) is unreferenced in `website/src/` and `generate_website_catalog.py`. CI triggers on `docs/identity/**` changes but never copies updated files into `website/public/mascots/`, so mascot updates silently ship stale images.
   - Fix: Remove `AEGIS_welcome.png`, copy/optimize resized images from `docs/identity/` at build time (or drop committed duplicates), and lower `ASSET_SIZE_WARN_BYTES` to `<= 1_500_000` (ideally 512 KiB).

4. **`[NIT]` [Standards / Security] Silent `Path(asset).name` stripping on `mascotAsset`**
   - File: [verify_website_build.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/verify_website_build.py#L88)
   - Code: `required_mascots.add(Path(asset).name)`
   - Failure scenario: Prevents path traversal into `dist/mascots/`, but if a catalog entry contained `../foo.png`, it silently verifies `foo.png` instead of failing closed.
   - Fix: Reject entries where `Path(asset).name != asset` (unless matching an explicit allowed prefix).

5. **`[NIT]` [Standards / Security] External stylesheet without SRI or CSP**
   - File: [index.html](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/index.html#L8-L13)
   - Code: `<link href="https://fonts.googleapis.com/css2?..." rel="stylesheet" />`
   - Failure scenario: External third-party CSS dependency lacks SRI/CSP (standard Google Fonts trade-off).
   - Fix: Self-host fonts under `website/public/` if strict offline/SRI posture is required.

6. **`[NIT]` [Standards] Uncleaned `setTimeout` in `useClipboard`**
   - File: [useClipboard.ts](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/lib/useClipboard.ts#L16-L18)
   - Code: `window.setTimeout(() => { setCopiedKey((prev) => (prev === key ? null : prev)); }, resetMs);`
   - Failure scenario: Rapid sequential copies leave prior timers active past unmount or clear state unexpectedly.
   - Fix: Store the timeout handle in a `useRef`, cancel before scheduling a new timer, and clear on unmount.

7. **`[NIT]` [Standards] `pull_request.paths` vs `push.paths` drift**
   - File: [deploy-website.yml](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/.github/workflows/deploy-website.yml#L12-L26)
   - Failure scenario: `pull_request` watches `tests/**` (L12), while `push` to `main` omits `tests/**`, allowing direct pushes touching only `tests/**` to bypass verification.
   - Fix: Add `"tests/**"` to `push.paths`.

8. **`[NIT]` [Standards] POSIX-only npm scripts**
   - File: [package.json](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/package.json#L7-L11)
   - Code: `"generate:catalog": "cd .. && python3 scripts/generate_website_catalog.py"`, `"build": "tsc --noEmit && vite build && cp dist/index.html dist/404.html"`
   - Failure scenario: Fails in Windows CMD/non-POSIX shells (Linux CI is unaffected).
   - Fix: Replace `cp` with a small Node one-liner (`node -e "fs.copyFileSync('dist/index.html','dist/404.html')"`) if Windows dev support is desired.

9. **`[NIT]` [Standards] Single JS bundle chunk exceeds 500 kB warning**
   - Evidence: `vite build` reports `dist/assets/index-D0QuyU5H.js 814.55 kB │ gzip: 229.14 kB`.
   - Fix: Route-level lazy loading or `manualChunks` for `recharts` when optimizing initial load.

### Fowler Smells (Judgement Calls)

- **Duplicated Code**: [CatalogPage.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/pages/CatalogPage.tsx#L65) and [SubagentDetailPage.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/pages/SubagentDetailPage.tsx#L48-L52) repeat the same `reportOnlyWriter` / `read-only` / `write-capable` label branching. Extract a helper into `website/src/lib/catalog.ts`.
- **Duplicated Code**: Copy-button markup and fallback hint are repeated across `CatalogPage.tsx`, `InstallPage.tsx`, `BeginnerGuidePage.tsx`, and `SubagentDetailPage.tsx`. Extract a shared `<CopyButton>`.
- **Middle Man**: [WorkflowsPage.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/pages/WorkflowsPage.tsx#L31-L41) defines `getLaneScope`, `getStageInputs`, and `getStageArtifacts` as one-line property pass-throughs. Inline them.
- **Speculative Generality**: [catalog.ts](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/lib/catalog.ts#L64-L74) `normalizeLanes` handles `{ lanes: [...] }` despite `lanes.json` and `generate_website_catalog.py` requiring a JSON array root. Remove the dead branch.
- **Divergent Change / Long File**: `BeginnerGuidePage.tsx` (878 lines), `CatalogPage.tsx` (810 lines), and `WorkflowsPage.tsx` (639 lines) mix copy/data, pure logic, subcomponents, and layout. Non-blocking; split if churn increases.

---

## Axis 2: Spec Review (Goldfish & AST Drift Audit)

1. **`[BLOCKER]` [Spec] Asset size warning threshold raised to 2 MiB, masking `AEGIS.png` (>1.5 MB)**
   - Spec (`docs/designs/aegis-showcase-site.md:174`): `"all referenced mascot assets exist in output under /AEGIS/ with reasonable bundled sizes (flagging unoptimized >1.5 MB files if any)"`.
   - Offending code ([verify_website_build.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/verify_website_build.py#L27)): `ASSET_SIZE_WARN_BYTES = 2 * 1024 * 1024  # 2 MiB warning threshold`
   - Failure scenario: `website/public/mascots/AEGIS.png` is `1,652,911` bytes (`1.65 MB` / `1.58 MiB`) and exceeds 1.5 MB, yet `verify_website_build.py` exits with `0 warnings`.
   - Fix: Set `ASSET_SIZE_WARN_BYTES = int(1.5 * 1000 * 1000)` (or `1_500_000`) and optimize `AEGIS.png` below the threshold.

2. **`[MAJOR]` [Spec] Subframe design gate not evidenced in branch**
   - Spec (`docs/designs/aegis-showcase-site.md:17,92,189`): `"Before frontend code tickets are implemented, create a new Subframe project named AEGIS and design all five pages ... in one batch"`.
   - Finding: Pages in `website/src/pages/*.tsx` are hand-authored React/Tailwind with no Subframe exports, dependency, or recorded design-gate artifact/link.
   - Fix: Either link/record the completed Subframe project artifact in the PR/spec or explicitly amend the spec if hand-authored implementation superseded the Subframe gate.

3. **`[MAJOR]` [Spec] Glossary and ADR 0001 contradict the shipped 6-route architecture**
   - Spec/ADR (`GLOSSARY.md:40`, `docs/adr/0001-website-in-monorepo-with-build-time-agent-sync.md:7`): state `"five-page"` site (`Overview`, `Workflows & Lanes`, `Skills & Agents`, `Beginner Guide`, `Install`). `docs/designs/aegis-showcase-site.md:9` says `"six-route"` while lines `17,74,75,92,189` still say `"five pages"`.
   - Offending code ([App.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/App.tsx#L10-L20)): ships 6 routes, adding `/agents/:agentId` (`SubagentDetailPage`).
   - Fix: Update `GLOSSARY.md`, ADR 0001, and the remaining lines of `docs/designs/aegis-showcase-site.md` to match the 6-route architecture.

4. **`[MAJOR]` [Spec] Silent fallback for unknown `/agents/:agentId` routes**
   - Spec (`docs/designs/aegis-showcase-site.md:107`): `"/agents/:agentId — Subagent Detail"`.
   - Offending code ([SubagentDetailPage.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/pages/SubagentDetailPage.tsx#L20-L21)): `const agent = catalog.subagents.find((a) => a.id === agentId) ?? catalog.subagents[0];`
   - Failure scenario: Invalid URLs (e.g., `/agents/does-not-exist`) silently render `architect` instead of a not-found state; crashes if `catalog.subagents` is empty.
   - Fix: Render a not-found view or `<Navigate to="/catalog?tab=agents" replace />` when no agent matches `agentId`.

5. **`[MAJOR]` [Spec] `SubagentDetailPage` clipboard failure omits text selection and required hint**
   - Spec (`docs/designs/aegis-showcase-site.md:154`): `"on failure, select the target text element and display a concise Press Ctrl/Cmd+C to copy hint."`
   - Offending code ([SubagentDetailPage.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/pages/SubagentDetailPage.tsx#L163)): calls `copy(skill.command, skill.id)` with no `selectElement` argument and renders only `"Ctrl/Cmd+C"` on the button instead of `"Press Ctrl/Cmd+C to copy"`.
   - Fix: Pass the command element ref to `copy(...)` and render the exact fallback hint (or reuse a shared `<CopyButton>`).

6. **`[MAJOR]` [Spec] `PageRulerRail` places active and queued section buttons outside `<nav aria-label="Sections">`**
   - Spec (`docs/designs/aegis-showcase-site.md:122`): `"interactive section links (aria-label="Sections") that transition from a compact bottom-right queue → active vertical word riding beside the rail → compact top-right passed stack"`.
   - Offending code ([PageRulerRail.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/components/PageRulerRail.tsx#L128-L174)): `<nav aria-label="Sections">` only wraps `passedSections`. Both `activeSection` (L146, marked `aria-hidden="true"`) and clickable `queuedSections` buttons (L163+) sit outside `<nav>`, hiding them from screen-reader landmark navigation.
   - Fix: Wrap all section navigation controls inside the single `<nav aria-label="Sections">`.

7. **`[MAJOR]` [Spec] Cross-route `/#performance` deep link does not scroll**
   - Offending code ([WorkflowsPage.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/pages/WorkflowsPage.tsx#L598)): `<Link to="/#performance">`.
   - Failure scenario: Neither `OverviewPage.tsx` nor `App.tsx` handles `location.hash` scrolling, so navigating from `/workflows` to `/#performance` lands at the top of `/` instead of the Performance section.
   - Fix: Add a `useEffect` on `location.hash` in `OverviewPage` (or a shared `ScrollToHash` helper in `App.tsx`) calling `scrollIntoView`.

8. **`[MAJOR]` [Spec] Chart row breakpoint uses `1280px` instead of `1200px`; legends are static**
   - Spec (`docs/designs/aegis-showcase-site.md:39,126`): `"(>=1200px: 3 equal columns; 768px–1199px: 2 columns...)"` and `"interactive legends"`.
   - Offending code ([PerformanceChartsRow.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/components/PerformanceChartsRow.tsx#L60)): `md:grid-cols-2 xl:grid-cols-3` uses Tailwind's `1280px` `xl` breakpoint (leaving `1200px–1279px` at 2 columns). Charts 1 and 3 render static text lines instead of interactive legends.
   - Fix: Use `min-[1200px]:grid-cols-3` (and `min-[1200px]:col-span-1`) and add toggleable Recharts/button legends for Charts 1 and 3.

9. **`[NIT]` [Spec] `PageRulerRail` numbers every 10% instead of every 5%**
   - Spec (`docs/designs/aegis-showcase-site.md:122`): `"numbered major ticks every 5%"`.
   - Offending code ([PageRulerRail.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/components/PageRulerRail.tsx#L15)): `MAJOR_STEP = 5`, but labels render only when `isTen = i % 10 === 0` (L203, L211).

10. **`[NIT]` [Spec] Hardcoded `V1.3 · MAIN` badge in `TopNav`**
    - Offending code ([TopNav.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/components/TopNav.tsx#L65)): `V1.3 · MAIN` is absent from `README.md` and the spec, and conflicts with `website/package.json:4` (`"version": "1.0.0"`).

11. **`[NIT]` [Spec] Hardcoded `128k` label and desktop hero mascot IDs**
    - Offending code ([FloatingAgentsHero.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/components/FloatingAgentsHero.tsx#L5-L6)): `LEFT_IDS` / `RIGHT_IDS` hardcode the 6 current subagents so future `.agents/agents/*` additions won't appear in desktop hero. Line 133 hardcodes `{indexPct}% of 128k` instead of formatting `catalog.totals.referenceContextWindow`.

12. **`[NIT]` [Spec] Incomplete `lanes.json` validation**
    - Offending code ([generate_website_catalog.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/generate_website_catalog.py#L227-L275)): `_validate_lanes` validates IDs and Skill/Subagent references, not required lane/stage prose/boolean fields (`name`, `scope`, `typicalEffort`, `whenToUse`, `whenToAvoid`, `title`, `purpose`, `inputs`, `artifacts`, `exitCriterion`, `goldfishGate`).

13. **`[NIT]` [Spec] Unused bundled mascot asset (`AEGIS_welcome.png`)**
    - `website/public/mascots/AEGIS_welcome.png` (793,514 bytes) is copied into `dist/mascots/` but never referenced in `website/src/`.

14. **`[NIT]` [Spec] Chart 3 caption omits illustrative disclaimer; `/aegis-setup` scope creep in commit `5f602d1`**
    - [PerformanceChartsRow.tsx](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/website/src/components/PerformanceChartsRow.tsx#L267): Chart 3 carries the `Conceptual Model` badge, but unlike Chart 1 (L142), omits explicit illustrative/non-benchmark wording.
    - Commit `5f602d1` bundles unrelated `/aegis-setup` governance files (`AGENTS.md` +14 lines, `docs/agents/{domain,issue-tracker,triage-labels}.md`).

### Clean Spec Checks (Verified)
- Zero forbidden unmerged PR references (`aegis-harness`, `harness.json`, `telegram-bridge`) and zero `GLOSSARY.md` `_Avoid_` violations in `website/src/`.
- `website/src/generated/catalog.json` is gitignored and matches `26` skills, `6` subagents, `1,200` index tokens, `29,213` full tokens, and `128,000` reference context window.
- `vite.config.ts` sets `base: "/AEGIS/"`, build emits `dist/404.html` matching `dist/index.html`, and `tests/test_install_parity.py` enforces verbatim `README.md` parity.

---

## Checks Performed

| Check | Command | Result |
| :--- | :--- | :--- |
| Python unit tests | `python3 -m unittest discover -s tests -v` | PASS (`43/43`, 0.372s) |
| Skill & agent validator | `python3 scripts/validate_skills.py --strict` | PASS (26 skills, 6 agents, 0 errors, 0 warnings, ~1200 index tokens) |
| Frontend typecheck | `npm --prefix website run typecheck` | PASS (`tsc --noEmit`, exit 0) |
| Frontend unit tests | `npm --prefix website test -- --run` | PASS (5 test files, `51/51`, exit 0; Recharts jsdom 0×0 container warnings logged) |
| Catalog generation + build | `npm --prefix website run build` | PASS (exit 0; chunk warning: `index-D0QuyU5H.js` 814.55 kB) |
| Production bundle verifier | `python3 scripts/verify_website_build.py` | PASS (4 text files, 7 mascots, 0 warnings — masks >1.5 MB `AEGIS.png`) |
| `npm audit` | `npm --prefix website audit --json` | BLOCKED (sandbox DNS: `EAI_AGAIN registry.npmjs.org`) |

## Limitations

- `npm audit` could not reach `registry.npmjs.org` inside the sandboxed environment; dependency vulnerability status remains unverified and should be run with network access before merge.
- No live browser E2E, visual regression, or GitHub Pages deployment run was executed.

---

## Actionable Remediation Checklist

- [ ] **[BLOCKER]** Lower `ASSET_SIZE_WARN_BYTES` in `scripts/verify_website_build.py:27` to `1_500_000` (1.5 MB) and optimize `AEGIS.png` (`1,652,911` bytes) below 1.5 MB.
- [ ] **[MAJOR]** Scope `.github/workflows/deploy-website.yml` permissions to `contents: read` at top level and `pages: write` / `id-token: write` on `jobs.deploy` only.
- [ ] **[MAJOR]** Pin all GitHub Actions to 40-char commit SHAs and pin `pyyaml` version in `.github/workflows/deploy-website.yml`.
- [ ] **[MAJOR]** Eliminate duplicate PNGs / stale `docs/identity/**` sync trap (sync/optimize at build time) and remove unused `website/public/mascots/AEGIS_welcome.png`.
- [ ] **[MAJOR]** Record or amend the Subframe design-gate requirement in `docs/designs/aegis-showcase-site.md`.
- [ ] **[MAJOR]** Align `GLOSSARY.md`, ADR 0001, and `docs/designs/aegis-showcase-site.md` wording from "five-page" to "six-route".
- [ ] **[MAJOR]** Handle unknown `/agents/:agentId` routes cleanly in `SubagentDetailPage.tsx` (not-found view or redirect) instead of falling back to `catalog.subagents[0]`.
- [ ] **[MAJOR]** Pass `selectElement` and render `"Press Ctrl/Cmd+C to copy"` on clipboard failure in `SubagentDetailPage.tsx` (or extract shared `<CopyButton>`).
- [ ] **[MAJOR]** Move `activeSection` and `queuedSections` inside `<nav aria-label="Sections">` in `PageRulerRail.tsx`.
- [ ] **[MAJOR]** Add hash-scroll handling for `/#performance` cross-route links from `WorkflowsPage.tsx:598`.
- [ ] **[MAJOR]** Change `PerformanceChartsRow.tsx:60` breakpoint from `xl:` (`1280px`) to `min-[1200px]:` and make Charts 1 & 3 legends interactive.
- [ ] **[NIT]** Address remaining nits: `MAJOR_STEP` 5% labels, `V1.3 · MAIN`, hardcoded `128k` / hero IDs, `Path(asset).name` strict check, `useClipboard` timeout cleanup, `push.paths` `tests/**`, `lanes.json` required-field checks, and Chart 3 caption disclaimer.
