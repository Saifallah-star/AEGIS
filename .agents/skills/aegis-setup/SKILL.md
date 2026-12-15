---
name: aegis-setup
description: >-
  Configure the repository for AEGIS engineering skills by setting up issue tracking, triage labels, domain docs, and optional Automation Harness config. Use when the user invokes /aegis-setup or initializes AEGIS workflows.
---

# AEGIS Repository Setup

Scaffold the per-repo configuration that the engineering skills assume:

- **Issue tracker**: where issues live (GitHub by default; local markdown is also supported out of the box)
- **Triage labels**: the strings used for the five canonical triage roles
- **Domain docs**: where `GLOSSARY.md` and ADRs live, and the consumer rules for reading them
- **Automation Harness (optional)**: per-repo `.aegis/harness.json` and `.gitignore` rules for unattended `Execute → Quality → Reflect` runs

This is a prompt-driven skill, not a deterministic script. Explore, present what you found, confirm with the user, then write.

## Process

### 1. Explore

Look at the current repo to understand its starting state. Read whatever exists; don't assume:

- `git remote -v` and `.git/config`: is this a GitHub repo? Which one?
- `AGENTS.md` at the repo root: does either exist? Is there already an `## Agent skills` section in either?
- `GLOSSARY.md` and `GLOSSARY-MAP.md` at the repo root
- `docs/adr/` and any `src/*/docs/adr/` directories
- `docs/agents/`: does this skill's prior output already exist?
- `.scratch/`: a sign that a local-markdown issue tracker convention is already in use
- Is the `triage` skill installed? (a `triage` skill folder alongside this one, or `triage` in your available skills.) This decides whether Section B runs at all.
- Monorepo signals: a `pnpm-workspace.yaml`, a `workspaces` field in `package.json`, or a populated `packages/*` with its own `src/`. These are present only in a genuinely large multi-package repo; their absence means single-context, which is almost every repo.
- `.aegis/harness.json` and `.gitignore`: is the Automation Harness already configured, and are `.aegis/*` + `!.aegis/harness.json` ignored properly?
- Default git base branch: detect via `git symbolic-ref refs/remotes/origin/HEAD` or current branch (fallback: `main`).
- Harness launcher availability: check whether `aegis-harness` is on `PATH` (`command -v aegis-harness`) or `./scripts/aegis-harness` exists in this repo.

### 2. Present findings and ask

Summarise what's present and what's missing. Then take the sections in order. One section, one answer, then the next.

Lead each section with the recommended answer so the user can accept it in a word. Give a one-line explainer only when the choice genuinely branches; skip the section entirely when exploration already settled it (Section B when `triage` isn't installed, Section C when there's no monorepo).

**Section A: Issue tracker.**

> Explainer: The "issue tracker" is where issues live for this repo. Skills like `to-tickets`, `triage`, and `to-spec` read from and write to it. They need to know whether to call `gh issue create`, write a markdown file under `.scratch/`, or follow some other workflow you describe. Pick the place you actually track work for this repo.

Default posture: these skills were designed for GitHub. If a `git remote` points at GitHub, propose that. If a `git remote` points at GitLab (`gitlab.com` or a self-hosted host), propose GitLab. Otherwise (or if the user prefers), offer:

- **GitHub**: issues live in the repo's GitHub Issues (uses the `gh` CLI)
- **GitLab**: issues live in the repo's GitLab Issues (uses the [`glab`](https://gitlab.com/gitlab-org/cli) CLI)
- **Local markdown**: issues live as files under `.scratch/<feature>/` in this repo (good for solo projects or repos without a remote)
- **Other** (Jira, Linear, etc.): ask the user to describe the workflow in one paragraph; the skill will record it as freeform prose

Record the choice in `docs/agents/issue-tracker.md`. The GitHub and GitLab templates carry a "PRs as a request surface" flag, defaulted **off**. Leave it off and don't raise it: a user who wants external PRs in the triage queue can flip the flag in the file later.

**Section B: Triage label vocabulary.** Skip this section entirely if the `triage` skill isn't installed (exploration told you), since an uninstalled skill needs no labels.

If it is installed, ask exactly one question:

> Do you want to keep the default triage labels? (recommended: **yes**)

The defaults are the five canonical roles, each label string equal to its name: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. On **yes**, write them as-is. Only if the user says no, usually because their tracker already uses other names (e.g. `bug:triage` for `needs-triage`), collect the overrides so `triage` applies existing labels instead of creating duplicates.

**Section C: Domain docs.** Default to **single-context** (one `GLOSSARY.md` + `docs/adr/` at the repo root). This fits almost every repo; write it without asking.

Offer **multi-context** (a root `GLOSSARY-MAP.md` pointing to per-context `GLOSSARY.md` files) only when exploration found monorepo signals. Then confirm which layout they want.

**Section D: Automation Harness (optional).**

> Explainer: The Automation Harness (`aegis-harness`) is an optional local runner that polls Ready Tickets into isolated git worktrees and runs `Execute → Quality → Reflect` unattended while keeping manual AEGIS skills unchanged.

Ask first:

> Do you want to enable the Automation Harness for this repo? (default: **no**)

On **no**, skip the rest of Section D. On **yes**, collect only the essential repo-specific choices and seed sensible defaults from [harness.json](./harness.json):

- **Backlog provider**: Harness v1 supports **GitHub Issues** (`"github"`) and **Local Markdown** (`"local_markdown"`).
  - If Section A chose GitHub or Local Markdown, pre-select that matching provider and confirm (for Local Markdown, confirm `local_tickets_dir`, default `.scratch`, and set `maintainers` to `[]`).
  - If Section A chose GitLab or Other, offer the two available Harness providers (**GitHub Issues** or **Local Markdown**).
- **Reuse prior answers & git defaults**: Reuse Section B's triage label strings for `labels.ready` and `labels.human` (with `labels.in_progress` defaulting to `"in-progress"`, `labels.escalated` defaulting to `"escalated"`, and `labels.resume` defaulting to `"resume"`), and set `base_branch` to the detected default git branch.
- **Maintainer allowlist** (only when provider is `"github"`): Ask for the GitHub username(s) allowed to trigger autonomous runs via `ready-for-agent` (`maintainers`; must be non-empty, fail-closed).
- **Concurrency, retries, timeouts & network opt-in**: Ask whether `Execute` tests require network access (`allow_network_in_execute`, recommended: **no** / `false`). Seed `max_parallel_worktrees` (`2`), `retry_budget` (`2`), `poll_interval_seconds` (`30`), `heartbeat_interval_seconds` (`15`), and `timeouts` (`execute: "20m"`, `quality: "10m"`, `reflect: "5m"`) from [harness.json](./harness.json), and let the user tweak any value in the Step 3 draft.

### 3. Confirm and edit

Show the user a draft of:

- The `## Agent skills` block to add to whichever of `AGENTS.md` is being edited (see step 4 for selection rules)
- The contents of `docs/agents/issue-tracker.md`, `docs/agents/domain.md`, and `docs/agents/triage-labels.md` (the last only when `triage` is installed)
- When Section D ran: the full `.aegis/harness.json` draft and the `.gitignore` lines (`.aegis/*` and `!.aegis/harness.json`)

Let them edit before writing.

### 4. Write

- If `AGENTS.md` exists, edit it.
- Else if `GEMINI.md` exists, edit it.
- If neither exists, create `AGENTS.md`.

Never create duplicate steering files; always edit the primary project instructions file that's already there.

If an `## Agent skills` block already exists in the chosen file, update its contents in-place rather than appending a duplicate. Don't overwrite user edits to the surrounding sections.

The block:

```markdown
## Agent skills

### Issue tracker

[one-line summary of where issues are tracked]. See `docs/agents/issue-tracker.md`.

### Triage labels

[one-line summary of the label vocabulary]. See `docs/agents/triage-labels.md`.

### Domain docs

[one-line summary of layout: "single-context" or "multi-context"]. See `docs/agents/domain.md`.

### Automation Harness

[one-line summary: provider, concurrency, retry budget]. Control via `/harness` or `aegis-harness`; config in `.aegis/harness.json`.
```

Include the `### Triage labels` sub-block, and write `docs/agents/triage-labels.md`, only when `triage` is installed and Section B ran. When it isn't, both are omitted.

Include the `### Automation Harness` sub-block, write `.aegis/harness.json`, and update `.gitignore` only when Section D ran.

When Section B ran on GitHub or GitLab, create each configured label the tracker lacks (`gh label create` / `glab label create`). When Section D ran with provider `"github"`, also ensure `labels.in_progress` (default `in-progress`), `labels.escalated` (default `escalated`), and `labels.resume` (default `resume`) exist on GitHub.

When Section D ran:

- Write `.aegis/harness.json` using [harness.json](./harness.json) as the seed template.
- Ensure `.gitignore` contains these exact entries (creating `.gitignore` if missing, without duplicating existing lines):

```gitignore
.aegis/*
!.aegis/harness.json
```

Then write the docs files using the seed templates in this skill folder as a starting point:

- [issue-tracker-github.md](./issue-tracker-github.md): GitHub issue tracker
- [issue-tracker-gitlab.md](./issue-tracker-gitlab.md): GitLab issue tracker
- [issue-tracker-local.md](./issue-tracker-local.md): local-markdown issue tracker
- [triage-labels.md](./triage-labels.md): label mapping (only if `triage` is installed)
- [domain.md](./domain.md): domain doc consumer rules + layout
- [harness.json](./harness.json): Automation Harness config seed template (only if Section D ran)

For "other" issue trackers, write `docs/agents/issue-tracker.md` from scratch using the user's description.

### 5. Done

Tell the user the setup is complete and which engineering skills will now read from these files. Mention they can edit `docs/agents/*.md` (and `.aegis/harness.json` when enabled) directly later; re-running this skill is only necessary if they want to switch issue trackers or restart from scratch.

If Section D ran:

- Note that the Harness kit requires only Python 3.10+ stdlib (`./scripts/aegis-harness` + `scripts/aegis_harness/`, which bundles stage JSON schemas under `scripts/aegis_harness/schemas/`) plus `git`, `agy`, and (for `"github"`) `gh`, with `git config user.name` and `git config user.email` set for host-owned commits.
- If exploration found `./scripts/aegis-harness` locally but **not** `aegis-harness` on `PATH`, mention the optional `PATH` symlink so `aegis-harness` works directly from bash:
  ```bash
  ln -sf "$(pwd)/scripts/aegis-harness" ~/.local/bin/aegis-harness
  ```
- If exploration did **not** find `aegis-harness` on `PATH` or at `./scripts/aegis-harness`, do **not** fetch or download files from GitHub automatically. Instead, print the following install instructions inline in your reply so the user can install the launcher without leaving their terminal or chat:

```text
Automation Harness config is ready in .aegis/harness.json, but the `aegis-harness` launcher was not found on PATH or at ./scripts/aegis-harness.

Install it using either option (scripts/aegis_harness/ includes the bundled stage JSON schemas):

1) Global Machine Install (recommended for reuse across repos — no scripts copied into projects):
   Prompt your agent:
   "Clone https://github.com/Saifallah-star/AEGIS to a temporary folder, copy .agents/skills/* to ~/.gemini/antigravity-cli/skills/, .agents/agents/* to ~/.gemini/antigravity-cli/agents/, and scripts/aegis-harness + scripts/aegis_harness/ to ~/.gemini/antigravity-cli/harness/, mark ~/.gemini/antigravity-cli/harness/aegis-harness executable, symlink ~/.local/bin/aegis-harness -> ~/.gemini/antigravity-cli/harness/aegis-harness (ensure ~/.local/bin is on PATH), and delete the temporary folder."

2) Per-Project Local Install (self-contained inside this repo):
   Prompt your agent:
   "Clone https://github.com/Saifallah-star/AEGIS to a temporary folder, copy .agents/skills/, .agents/agents/, scripts/aegis-harness, and scripts/aegis_harness/ into this repository (.agents/ and scripts/), mark scripts/aegis-harness executable, and delete the temporary folder."
```
