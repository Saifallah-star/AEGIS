# AEGIS Automation Harness — Architecture & Walkthrough

This document explains how the **AEGIS Automation Harness** works, why specific architectural decisions were made, and walks through a complete low-level example of a single GitHub Issue moving from **Ready Ticket** to pull request.

> **Status**: Implementation & architecture guide synced with [Spec #5](https://github.com/Saifallah-star/AEGIS/issues/5) (Tickets `#6`–`#10`).
>
> **Canonical references**:
> - Formal Spec: [GitHub Issue #5](https://github.com/Saifallah-star/AEGIS/issues/5)
> - In-chat wrapper skill: [`/harness`](../.agents/skills/harness/SKILL.md)
> - Domain vocabulary: [GLOSSARY.md](../GLOSSARY.md)
> - Manual AEGIS lifecycle: [docs/WORKFLOW.md](./WORKFLOW.md)
> - Architectural Decision Records: [ADR 0001](./adr/0001-local-dispatcher-harness.md) · [ADR 0002](./adr/0002-per-repo-backlog-provider.md) · [ADR 0003](./adr/0003-bounded-autofix-and-per-cycle-reflect.md)

---

## 1. What the Harness Is (and How It Coexists with Manual AEGIS)

AEGIS skills and subagents (`.agents/skills/` and `.agents/agents/`) are **manual and prompt-driven by default**. The **Harness** (`aegis-harness`) is an optional, portable Python 3.10+ stdlib CLI installed alongside `.agents/` that chains **Execute → Quality → Reflect** deterministically across a repository's backlog without replacing or locking out manual work.

- **No stateful repo "mode"**: Whenever the Harness is not running, you use `agy` and all manual skills (`/tdd`, `/grill-with-docs`, `/implement`, `/code-review`, subagents) identically to today.
- **Process, not a lock**: Starting the Harness runs a local watcher/runner process; stopping it exits that process cleanly.

### How the Harness Differs from `/implement-spec`

[implement-spec](../.agents/skills/implement-spec/SKILL.md) already runs parallel tickets for one **Spec**, invokes `/code-review`, fixes blockers, and opens a PR. The Harness differs in **who enforces the loop and whether it survives unattended**:

| Dimension | `/implement-spec` (Manual Skill) | Automation **Harness** (`aegis-harness`) |
| :--- | :--- | :--- |
| **Orchestrator** | An LLM inside one active `agy` chat (stops if the chat closes or context degrades) | A deterministic **Python 3.10+ stdlib CLI** spawning fresh `agy -p` subprocesses per stage |
| **Scope & PRs** | One **Spec** → merges its tickets into one integration branch and one PR | Entire backlog across Specs → claims each **Ready Ticket** into its own worktree, branch, and PR |
| **Quality loop** | Prompt-driven ("run `/code-review`, fix blockers, re-verify") | **Code-enforced**: fresh zero-context `agy -p` (verified via distinct `conversation_id`), schema-validated JSON verdict, hard **Retry Budget** (`N = 2`), and automatic **Escalation** |
| **Privilege boundary** | Chat agent runs git/PR commands directly | **Split-Privilege**: `agy -p --sandbox --mode auto` mounts `.git/` read-only; Python enforces the maintainer allowlist and exclusively owns `git commit`, `git push`, PR, and tracker mutations |
| **Post-run `Reflect`** | Not included (run `/retro` manually) | Runs **`Reflect` automatically** after every completed or naturally escalated cycle and opens a draft PR only when concrete rule/skill edits exist |
| **Audit & crash safety** | Chat transcript only | Durable `.aegis/runs/` **Run Records**, atomic PID/heartbeat locks, and preserved worktrees on crash, forced stop, or **Escalation** |

---

## 2. System Architecture & Split-Privilege Boundary

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                             Developer / User                            │
│   Bash CLI:  aegis-harness watch | run | stop | status                  │
│   agy Chat:  /harness watch | run | stop | status  (thin skill wrapper) │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│           Host Python 3.10+ Stdlib Dispatcher (aegis-harness)           │
│  • Polls backlog provider (GitHub Issues via `gh` OR Local Markdown)    │
│  • Enforces Ready Ticket gate + case-insensitive maintainer allowlist   │
│  • Serializes state (.aegis/state.lock) & fetches (.aegis/git.lock)     │
│  • Manages atomic PID/heartbeat locks (.aegis/locks/) & .aegis/state    │
│  • Creates up to N isolated git worktrees (.aegis/worktrees/<slug>)     │
│  • Owns ALL git commits, git push, PRs, and tracker mutations           │
│  • Validates outer JSON envelope + structured_output; writes Run Records│
└──────────┬────────────────────────┬────────────────────────┬────────────┘
           │                        │                        │
           ▼                        ▼                        ▼
┌─────────────────────┐  ┌─────────────────────┐  ┌───────────────────────┐
│  Execute (agy -p)   │  │  Quality (agy -p)   │  │  Reflect (agy -p)     │
│  --sandbox*         │  │  FRESH ZERO-CONTEXT │  │  FRESH ZERO-CONTEXT   │
│  --mode auto        │  │  --sandbox          │  │  --sandbox            │
│  --json-schema      │  │  --mode auto        │  │  --mode auto          │
│                     │  │  --json-schema      │  │  --json-schema        │
│  Implements Ticket  │  │  Writes single file │  │  Reads .aegis/        │
│  via TDD; returns   │  │  in docs/reviews/;  │  │  reflect-input/;      │
│  commit_message     │  │  returns APPROVE or │  │  returns commit_      │
│  (no git commit)    │  │  REQUEST_CHANGES    │  │  message (no commit)  │
└──────────┬──────────┘  └──────────┬──────────┘  └───────────┬───────────┘
           │                        │                         │
           └──────────────┬─────────┘                         ▼
                          ▼                         Draft PR ONLY when
                Human-in-the-Loop                   concrete edits exist
                 PR Merge Gate                      (Human Merge Gate)

* `Execute` passes `--sandbox --mode auto` by default; `allow_network_in_execute: true`
  omits `--sandbox` only for `Execute` while host-owned commits still apply uniformly.
```

### Installed Kit Files & Bundled Schemas

The Harness kit requires **Python 3.10+ standard library only** (zero third-party pip packages) plus `git`, `agy`, and (for `provider == "github"`) `gh`:

- `./scripts/aegis-harness` — Executable CLI launcher (or globally installed at `~/.gemini/antigravity-cli/harness/aegis-harness` with an optional `~/.local/bin/aegis-harness` symlink on `PATH`).
- `scripts/aegis_harness/` — Python package implementing config/preflight, backlog providers, workspace/lock manager, stage runner, orchestrator, lifecycle/IPC, and `Reflect`.
- `scripts/aegis_harness/schemas/` — Bundled JSON schemas passed directly via `--json-schema <path>` (read by the `agy` host CLI before sandboxing):
  - `scripts/aegis_harness/schemas/execute_result.schema.json`
  - `scripts/aegis_harness/schemas/quality_verdict.schema.json`
  - `scripts/aegis_harness/schemas/reflect_result.schema.json`

### Local Runtime Directory (`.aegis/` & `.gitignore` Tracking Rules)

The repository `.gitignore` **must** contain:

```gitignore
.aegis/*
!.aegis/harness.json
```

This keeps `.aegis/harness.json` (zero secrets) trackable in git across maintainers while ensuring every runtime artifact below is always ignored and can never leak into a commit:

| Path | Tracked? | Purpose |
| :--- | :--- | :--- |
| `.aegis/harness.json` | Yes (`!.aegis/harness.json`) | Per-repo Harness configuration created during `/aegis-setup` (provider, base branch, maintainer allowlist, labels, concurrency `N`, retry budget, poll/heartbeat intervals, network opt-in, stage timeouts) |
| `.aegis/watcher.pid` | Ignored | JSON PID + IPC flags (`drain_requested`, `force_abort_requested`) so `stop` and `status` coordinate without races across terminals or `agy` chat |
| `.aegis/watcher.log` | Ignored | Combined stdout/stderr log when running detached (`watch --detach` / `/harness watch`) |
| `.aegis/locks/<slug>.lock` | Ignored | Atomic (`O_CREAT \| O_EXCL`) per-Ticket PID + heartbeat lockfile (`pid`, `ticket_id`, `slug`, `stage`, `attempt`, `worktree_path`, `branch`, `started_at`, `heartbeat_at`) used for single-owner dispatch and dead-PID crash recovery |
| `.aegis/state.json` | Ignored | Atomically persisted runtime state (`in_progress`, `ready_for_human_merge`, `completed`, `escalated`, branch/SHA/PR/reflect links) — keeps Local Markdown ticket files strictly read-only |
| `.aegis/state.lock` | Ignored | Exclusive POSIX `fcntl.flock` mutex serializing `.aegis/state.json` read-modify-writes, `.aegis/watcher.pid` updates, and startup stale-lock recovery |
| `.aegis/git.lock` | Ignored | Exclusive POSIX `fcntl.flock` mutex serializing `git fetch` across concurrent worktree slots |
| `.aegis/worktrees/<slug>/` | Ignored | Isolated git worktree per active Ticket (removed on clean completion; preserved on crash, `stop --force`, or **Escalation**); temporary `.aegis/worktrees/reflect-<slug>/` is used during `Reflect` and always cleaned up |
| `.aegis/ticket-context/spec.md` | Ignored | Inside a Ticket worktree: host-staged copy of an untracked local Spec file (e.g., gitignored `.scratch/<feature>/spec.md`) or a maintainer-authored GitHub Spec Issue (`Spec: #N` / `## Parent` `#N`, body only — never comments) so sandboxed `Execute`/`Quality` can read it locally |
| `.aegis/reflect-input/` | Ignored | Inside the temporary Reflect worktree: host-staged copies of the pre-reflect **Run Record** and Ticket `docs/reviews/` reports, deleted by the host before diff inspection |
| `.aegis/runs/<slug>.json` | Ignored | Durable **Run Record** documenting attempts, commits, review paths, verdicts, session telemetry, host errors, escalation reason, and `Reflect` outcome (prior records archived to `.aegis/runs/<slug>.<YYYYMMDD-HHMMSS>.json` on re-runs) |

---

## 3. CLI Commands & Exit Semantics

The Harness is exposed both directly in bash and via the thin [`/harness`](../.agents/skills/harness/SKILL.md) skill inside `agy` chat:

| Command (Bash) | In-Chat Skill (`agy`) | Behavior |
| :--- | :--- | :--- |
| `aegis-harness watch [--detach]` | `/harness watch` | Polls for **Ready Tickets** and dispatches up to `N` parallel worktrees continuously until stopped. Foreground in bash by default; `/harness watch` **always** passes `--detach` so chat control returns immediately and prints the watcher PID and `.aegis/watcher.log` path. |
| `aegis-harness run [--ticket <id>] [--clean-worktree]` | `/harness run [--ticket <id>] [--clean-worktree]` | One-shot pass over currently unblocked **Ready Tickets** in waves (or one specific Ticket for smoke-testing/re-running/resuming), exiting automatically when complete. `--clean-worktree` confirms automatic cleanup of a conflicting or dirty escalated worktree/branch before starting fresh. |
| `aegis-harness status` | `/harness status` | Displays watcher state (`running` / `draining` / `stopped`), active worktrees/locks with heartbeats, resumable force-stopped Tickets (`resume`), and escalated Tickets (`escalated`). |
| `aegis-harness stop` (or 1st `Ctrl-C`) | `/harness stop` | **Graceful drain** (non-blocking): sets `drain_requested: true`, sends `SIGTERM`, stops claiming new Ready Tickets while letting in-flight runs finish cleanly, and exits `0` immediately. |
| `aegis-harness stop --force` (or 2nd `Ctrl-C`) | `/harness stop --force` | **Forced abort**: sets `force_abort_requested: true`, sends `SIGUSR1`, terminates active child `agy` process groups (`SIGTERM`, escalating to `SIGKILL` after 5s), clears locks, preserves git worktrees, and marks interrupted `Execute`/`Quality` Tickets with the `resume` label (`aborted_by_user`) so they can be resumed in-place later without escalating PRs already approved and running `Reflect`. |

**CLI Exit Codes**:
- **`0`**: Clean success (`run` drained with zero escalations, `run --ticket` approved, `watch` detached or drained cleanly, `stop` signaled or watcher already stopped, `status` printed).
- **`1`**: Configuration error, startup preflight failure (e.g., missing git identity, empty GitHub `maintainers`, failed `gh auth status`), CLI usage error, duplicate live watcher, or `--ticket <id>` not found / failed the Ready Ticket gate.
- **`2`**: `run` or `run --ticket` completed with one or more Tickets entering **Escalation**.

---

## 4. Why We Made Specific Decisions

Every major constraint in the Harness solves a concrete failure mode of unattended AI automation:

| Decision | Why We Chose It | Alternative Rejected & Risk Avoided | ADR |
| :--- | :--- | :--- | :--- |
| **Local Python 3.10+ stdlib CLI (no external deps)** | Matches `scripts/validate_skills.py`, requires zero build/install tooling in target repos, and directly uses local credentials, `agy`, and git worktrees. | **GitHub Actions CI** adds runner timeouts, slower debugging, and higher CI secret/prompt-injection exposure. **Node/TS** adds package install overhead to every target repo. | [ADR 0001](./adr/0001-local-dispatcher-harness.md) |
| **Explicit process + `/harness` wrapper (no repo "mode")** | Manual skills stay available at all times; a reboot or terminal crash never wedges the repo in a locked "Harness mode". Dual bash + `/harness` UX supports both terminal and in-chat workflows. | **Stateful repo mode flag** breaks manual work after crashes. **Foreground-only inside `agy`** would block the chat turn so you couldn't type `/harness stop`. | [ADR 0001](./adr/0001-local-dispatcher-harness.md) |
| **Split-Privilege (`--sandbox --mode auto` for `agy`; Python owns `git commit`/`push`/PR/tracker)** | `agy --sandbox` mounts `.git/` read-only, blocking `.git/hooks` tampering, unauthorized commits, arbitrary pushes, or credential exfiltration even under prompt injection. Per-repo `allow_network_in_execute` still supports network-dependent tests. | **Unrestricted `--dangerously-skip-permissions`** gives unattended agent sessions full host, network, and GitHub CLI write access. | [ADR 0001](./adr/0001-local-dispatcher-harness.md) |
| **Graceful drain + safe `--force` abort** | Draining avoids wasting tokens on mid-flight Tickets. When `--force` is needed, preserving the worktree and entering **Escalation** prevents silent loss of partial edits or collisions with half-pushed draft PRs. | **Auto-resetting aborted Tickets to `ready-for-agent` and deleting worktrees** destroys partial work and leaves orphaned remote draft PRs. | [ADR 0001](./adr/0001-local-dispatcher-harness.md) |
| **Human-in-the-loop PR merge boundary** | Caps blast radius of any defect missed by `Quality` while keeping review fast via structured `docs/reviews/` reports and concise Run Record summaries. | **Auto-merge on green** turns any missed security or spec-drift bug directly into a `main` regression. | [ADR 0001](./adr/0001-local-dispatcher-harness.md) |
| **Per-repo backlog provider + read-only Local Markdown** | Lets target repos choose GitHub Issues or offline Local Markdown during `/aegis-setup`. Storing transient state in `.aegis/state.json` keeps parallel worktrees conflict-free and avoids dirtying the developer's main working tree. | **Mutating Ticket markdown files during parallel runs** causes git merge conflicts across worktrees or dirties uncommitted changes in the main repo. | [ADR 0002](./adr/0002-per-repo-backlog-provider.md) |
| **Maintainer allowlist + strict Ready Ticket gate** | Prevents untrusted actors on public repos from triggering autonomous runs and stops parallel workers from implementing blocked downstream Tickets prematurely. | **Trusting any `ready-for-agent` label without actor or dependency checks** invites prompt injection and wasted work on unready prerequisites. | [ADR 0002](./adr/0002-per-repo-backlog-provider.md) |
| **Verified `agy` JSON envelope + separate Retry Budget vs. immediate Escalation** | Parsing `envelope["structured_output"]` validated against bundled schemas (and `finished_reason: "print_timeout"` / exit code `3`) eliminates brittle regex parsing over prose and stops timeouts or malformed runs from burning 3× quota. | **Regex-parsing markdown** risks misclassifying a broken review as `APPROVE`. **Retrying timeouts** burns quota on hung test suites. | [ADR 0003](./adr/0003-bounded-autofix-and-per-cycle-reflect.md) |
| **Per-cycle `Reflect` draft PRs with no-op suppression** | Captures learnings from both smooth and naturally escalated runs immediately, while skipping draft PR creation when no concrete `AGENTS.md`/skill edit is proposed—preventing empty PR churn. | **Always opening a draft PR** spams empty PRs on clean runs. **Post-merge-only `Reflect`** misses learnings from escalated/abandoned runs. | [ADR 0003](./adr/0003-bounded-autofix-and-per-cycle-reflect.md) |

---

## 5. Bounded Auto-Fix Loop & Automatic Escalation

### Loop Timeline (Default Retry Budget `N = 2` → 3 Total Attempts)

```text
Ticket claimed (atomic lockfile written, conflict check passed, worktree created, heartbeat running)
  │
  ▼
[Attempt 1] Execute (sandboxed agy -p) ──▶ returns commit_message (no git commit)
  │         ──▶ Python validates diff, runs git commit & pushes Draft PR
  ▼
[Attempt 1] Quality (fresh zero-context agy -p, distinct conversation_id + JSON schema)
  │         ──▶ writes single file in docs/reviews/ (no git commit)
  ├─▶ verdict: "APPROVE" (blocking_count: 0)
  │         ──▶ Python commits review, removes ready-for-agent + in-progress, marks PR ready ──▶ Reflect ──▶ Done
  ├─▶ timeout / crash / invalid JSON / boundary violation
  │         ──▶ IMMEDIATE ESCALATION (0 retries burned)
  └─▶ verdict: "REQUEST_CHANGES" (blocking_count >= 1)
            ──▶ Python commits review & pushes ──▶ Retry 1 of 2 (passes review_path to Execute)
        │
        ▼
[Attempt 2] Execute fixes findings ──▶ Python commits & pushes ──▶ fresh Quality
  ├─▶ "APPROVE"         ──▶ Python commits review, removes labels, marks PR ready ──▶ Reflect ──▶ Done
  └─▶ "REQUEST_CHANGES" ──▶ Python commits review & pushes ──▶ Retry 2 of 2 (passes new review_path)
        │
        ▼
[Attempt 3] Execute fixes findings ──▶ Python commits & pushes ──▶ fresh Quality
  ├─▶ "APPROVE"         ──▶ Python commits review, removes labels, marks PR ready ──▶ Reflect ──▶ Done
  └─▶ "REQUEST_CHANGES" ──▶ Retry Budget exhausted (0 left) ──▶ AUTOMATIC ESCALATION
```

### Complete Escalation Trigger Matrix (8 Reasons)

| Trigger | Retries Consumed | `escalation_reason` | Runs `Reflect`? |
| :--- | :--- | :--- | :--- |
| `Quality` returns `REQUEST_CHANGES` on the final attempt | All (`retry_budget`) | `retry_budget_exhausted` | Yes |
| `Execute` returns `status: "blocked"` or `tests_passed: false` | 0 (immediate) | `execute_failed` | Yes |
| `Execute` or `Quality` hits `finished_reason: "print_timeout"`, exit code `3`, or host watchdog (`timeout + 30s`) | 0 (immediate) | `stage_timeout` | Yes |
| Non-zero exit, malformed/non-`SUCCESS` JSON, schema/diff/symlink/isolation mismatch, no-op retry, or unauthorized edit | 0 (immediate) | `invalid_stage_output` | Yes |
| Host `git` (`commit`/`push`/`worktree`) or `gh` mutation fails mid-Ticket | 0 (immediate) | `host_command_failed` | No |
| Existing branch or worktree already present for a newly claimed Ticket | 0 (immediate) | `worktree_conflict` | No |
| Startup finds `.aegis/locks/<slug>.lock` owned by a dead PID during `execute`/`quality` | 0 (immediate) | `stale_lock_crash` | No |
| User triggers `stop --force` or 2nd `Ctrl-C` during `execute`/`quality` | 0 (immediate) | `aborted_by_user` | No |

*(Note: A dead-PID crash or `stop --force` during post-`APPROVE` `Reflect` does **not** escalate the already-approved PR; it records `reflect.status: "warning"`, cleans up temporary reflect artifacts, and keeps `final_status: "ready_for_human_merge"`.)*

### Deterministic Escalation Sequence (6 Steps)

1. **Halt retries permanently** so the watcher never loops on the Ticket again.
2. **Preserve the git worktree and branch** (`.aegis/worktrees/<slug>/` and `aegis/<slug>`) so the developer can inspect or finish the work manually without data loss.
3. **Persist the pre-reflect Run Record** (`.aegis/runs/<slug>.json`) with `final_status: "escalated"`, exact `escalation_reason`, and `preserved_worktree`.
4. **Perform best-effort provider handoff**:
   - **GitHub Issues (normal escalation)**: removes `in-progress` and `ready-for-agent`, adds **`ready-for-human`** and **`escalated`**, updates `.aegis/state.json` to `escalated`, and posts a concise handoff comment with `escalation_reason`, Draft PR link (if opened), latest `review_path`, preserved local worktree path, and Run Record path.
   - **GitHub Issues (force quit / `aborted_by_user`)**: removes `in-progress` and `ready-for-agent`, adds **`resume`** (so unfinished work is clearly distinguished from failed escalations), preserves the worktree/branch, and posts resume instructions. Re-adding `ready-for-agent` (or running `aegis-harness run --ticket <id>`) resumes in-place on the preserved worktree/branch (jumping directly to `Quality` if `Execute` had already committed cleanly).
   - **Fast worktree pre-check on re-run**: When `ready-for-agent` is re-applied to an `escalated` ticket (or on an unexpected collision without `escalated`/`resume`), Python first inspects `.aegis/worktrees/<slug>/` and branch `aegis/<slug>` for uncommitted changes or commits ahead of `base_ref` before mutating anything. Clean empty `escalated` leftovers are cleaned automatically; dirty/committed `escalated` worktrees and unexpected collisions report exact findings and prompt interactively (or accept `--clean-worktree`) to either investigate manually or clean and start fresh.
   - **Local Markdown**: writes `status: "escalated"`, reason, and worktree path into `.aegis/state.json` (surfaced under `Resumable tickets` for `aborted_by_user` or `Escalated tickets` in `aegis-harness status`; re-enter via `aegis-harness run --ticket <id>`).
   - If the provider API call itself fails, Python appends the error to `host_errors[]` in the Run Record and continues to lock cleanup.
5. **Run `Reflect` if enabled by the trigger matrix**: updates the active lock to `stage: "reflect"`, runs `Reflect` once against the escalated Run Record, and persists the final Run Record.
6. **Remove the active lockfile** (`.aegis/locks/<slug>.lock`) after any eligible `Reflect` completes.

---

## 6. Low-Level Walkthrough: GitHub Issue `#42`

This trace follows a single GitHub Issue from discovery to PR creation (passing on Attempt 2 after one `Quality` rejection), followed by the exact contrast if Attempt 3 had escalated instead.

### Step 0: Repo Config & Ready Ticket Gate

**`.aegis/harness.json`** (tracked in git via `!.aegis/harness.json`):
```json
{
  "provider": "github",
  "base_branch": "main",
  "maintainers": ["Saifallah-star"],
  "local_tickets_dir": ".scratch",
  "labels": {
    "ready": "ready-for-agent",
    "in_progress": "in-progress",
    "human": "ready-for-human",
    "escalated": "escalated",
    "resume": "resume"
  },
  "max_parallel_worktrees": 2,
  "retry_budget": 2,
  "poll_interval_seconds": 30,
  "heartbeat_interval_seconds": 15,
  "allow_network_in_execute": false,
  "timeouts": {
    "execute": "20m",
    "quality": "10m",
    "reflect": "5m"
  }
}
```

**GitHub Issue `#42`**:
- **Title**: `Add CSV export endpoint for user reports`
- **Labels**: `ready-for-agent` (most recently applied by `Saifallah-star`)
- **Body** *(issue comments are excluded from prompts for prompt-injection hygiene)*:
  ```markdown
  Spec: docs/designs/user-export.md
  Blocked by: #40, #41

  ## Acceptance Criteria
  - GET /api/reports/{id}/export returns CSV for the owning user only
  - Returns 403 for non-owners
  ```

Python evaluates the **Ready Ticket** gate via `gh`:
1. `ready-for-agent` present, not already `in_progress`/`ready_for_human_merge`/`completed`/`escalated`, and no live lock at `.aegis/locks/ticket-42.lock` → **pass**
2. Paginated issue timeline confirms the most recent `labeled` event for `ready-for-agent` has `actor.login.lower()` in lowercased `maintainers` (`saifallah-star`) → **pass**
3. `Spec:` resolves either to a committed file inside the repo root at `origin/main` (e.g., `docs/designs/user-export.md`) **or** a maintainer-authored GitHub Spec Issue (`Spec: #5`, `Part of #5`, or `## Parent` `#5`, fetched body-only without comments and staged into `.aegis/ticket-context/spec.md`) → **pass**
4. Native `issue_dependencies_summary.blocked_by == 0` (when present) and body blockers `#40`, `#41` are `CLOSED` → **pass**

### Step 1: Claim, Atomic Lockfile & Isolated Worktree (Python Host)

```bash
gh issue edit 42 --add-label in-progress
git worktree add -b aegis/ticket-42 .aegis/worktrees/ticket-42 origin/main
```

**`.aegis/locks/ticket-42.lock`** (created atomically with `O_CREAT | O_EXCL`; `heartbeat_at` refreshed every `heartbeat_interval_seconds`):
```json
{
  "pid": 18422,
  "ticket_id": "42",
  "slug": "ticket-42",
  "stage": "execute",
  "attempt": 1,
  "started_at": "2026-12-12T19:00:02Z",
  "heartbeat_at": "2026-12-12T19:00:02Z",
  "worktree_path": ".aegis/worktrees/ticket-42",
  "branch": "aegis/ticket-42",
  "reflect_worktree_path": null,
  "reflect_branch": null
}
```

### Step 2: Attempt 1 — `Execute` (Sandboxed `agy -p`) & Host Commit

Python invokes `agy` inside `.aegis/worktrees/ticket-42` via `subprocess` argv array (never `shell=True`, never passing `-c`/`--continue`/`--resume`/`--dangerously-skip-permissions`):

```bash
agy --sandbox --mode auto \
  --print-timeout 20m \
  --output-format json \
  --json-schema /abs/path/to/scripts/aegis_harness/schemas/execute_result.schema.json \
  --prompt="Implement Ticket #42 following /tdd and /codebase-design.
Spec: docs/designs/user-export.md
Ticket body: <issue #42 body>
Do NOT run git commit or git push (.git/ is read-only inside --sandbox). Return a concise commit_message in JSON."
```

**Verified outer `agy -p` JSON envelope (`exit_code == 0`)**:
```json
{
  "conversation_id": "1ebb5c45-d0bc-4f26-a710-29436fdac7e4",
  "status": "SUCCESS",
  "duration_seconds": 42.18,
  "num_turns": 6,
  "structured_output": {
    "status": "completed",
    "commit_message": "feat(export): add CSV export endpoint for user reports (#42)",
    "tests_command": "pytest tests/test_export.py",
    "tests_passed": true,
    "summary": "Implemented GET /api/reports/{id}/export CSV serializer and happy-path tests."
  },
  "usage": {
    "input_tokens": 17439,
    "output_tokens": 1165,
    "thinking_tokens": 1119,
    "cache_read_tokens": 0,
    "total_tokens": 18604
  }
}
```

> **Verified Timeout Contract**: If a stage exceeds `--print-timeout`, `agy` exits with code `3` and emits `"status": "ERROR"` and `"finished_reason": "print_timeout"` (and the Python host enforces a safety watchdog at `timeout + 30s`). Python classifies either condition as `stage_timeout` and escalates immediately without burning retries.

**Post-`Execute` host validation, commit & Draft PR `#45` (Python Host)**:
1. Validate `envelope["status"] == "SUCCESS"`, non-empty `conversation_id`, and `envelope["structured_output"]` against `scripts/aegis_harness/schemas/execute_result.schema.json`.
2. Confirm `status == "completed"`, `tests_passed == true`, non-empty `commit_message` & `tests_command`, `HEAD` unchanged (agent made zero commits), and `git status --porcelain` is non-empty.
3. Host commits, captures real `commit_sha` (`7a3f91d`), pushes, and opens Draft PR `#45`:
   ```bash
   git -C .aegis/worktrees/ticket-42 add -A
   git -C .aegis/worktrees/ticket-42 commit -m "feat(export): add CSV export endpoint for user reports (#42)"
   git -C .aegis/worktrees/ticket-42 push -u origin aegis/ticket-42
   gh pr create --draft --base main --head aegis/ticket-42 \
     --title "feat: add CSV export endpoint (#42)" \
     --body "Closes #42
   Spec: docs/designs/user-export.md

   (Draft — awaiting Quality stage)"
   ```

### Step 3: Attempt 1 — `Quality` (Fresh Zero-Context `agy -p`)

Python invokes a **fresh** `agy` session inside `.aegis/worktrees/ticket-42` with `--sandbox --mode auto` (zero conversation history from `Execute`):

```bash
agy --sandbox --mode auto \
  --print-timeout 10m \
  --output-format json \
  --json-schema /abs/path/to/scripts/aegis_harness/schemas/quality_verdict.schema.json \
  --prompt="Run /code-review and /security-audit on origin/main...HEAD against Spec docs/designs/user-export.md and Ticket #42.
Write the full report to docs/reviews/2026-12-12_ticket-42_attempt-1_review.md.
Do NOT edit any other file and do NOT run git commit or git push."
```

**`scripts/aegis_harness/schemas/quality_verdict.schema.json`**:
```json
{
  "type": "object",
  "required": ["verdict", "review_path", "blocking_count", "summary"],
  "additionalProperties": false,
  "properties": {
    "verdict": { "type": "string", "enum": ["APPROVE", "REQUEST_CHANGES"] },
    "review_path": { "type": "string", "minLength": 1 },
    "blocking_count": { "type": "integer", "minimum": 0 },
    "summary": { "type": "string", "minLength": 1 }
  }
}
```

**`envelope["structured_output"]` returned by `Quality` (Attempt 1, distinct `conversation_id: "8b90e211-..."`)**:
```json
{
  "verdict": "REQUEST_CHANGES",
  "review_path": "docs/reviews/2026-12-12_ticket-42_attempt-1_review.md",
  "blocking_count": 1,
  "summary": "[BLOCKER] Security/IDOR: export_report() in src/export.py:48 does not verify report.owner_id == current_user.id."
}
```

**Python deterministic validation & host review commit**:
1. `envelope["status"] == "SUCCESS"` and `structured_output` matches `quality_verdict.schema.json` → **pass**
2. **Zero-context isolation proof**: `quality.conversation_id` (`8b90e211-...`) ≠ `execute.conversation_id` (`1ebb5c45-...`) → **pass**
3. `HEAD` unchanged (zero agent commits) → **pass**
4. `review_path` is a non-symlink file inside `<worktree>/docs/reviews/` containing non-empty UTF-8 text, and `git status --porcelain` shows **exactly one** changed/untracked path matching `review_path` → **pass**
5. `verdict == "REQUEST_CHANGES"` and `blocking_count >= 1` → **pass**
6. Host commits `review_path` (`git add -- <review_path> && git commit -m "docs(review): ticket-42 attempt 1"`) and pushes to `origin` → **pass**
7. Retries used `0 < retry_budget (2)` → **route back to `Execute` (Attempt 2)**

### Step 4: Attempt 2 (Retry 1 of 2) — Fix, Host Commit, Fresh `Quality` & Approval

1. Python invokes `Execute` in `.aegis/worktrees/ticket-42` pointing directly at `docs/reviews/2026-12-12_ticket-42_attempt-1_review.md` and its summary.
2. `Execute` adds the ownership check and a 403 IDOR regression test and returns `structured_output` with `commit_message: "fix(export): enforce report ownership check with 403 IDOR test (#42)"` and `tests_passed: true` (no agent commit).
3. Python verifies non-empty diff (rejecting no-op retries), commits `b9e41c2`, and pushes `aegis/ticket-42` to `origin`.
4. Python spawns a fresh zero-context `Quality` `agy` session (distinct `conversation_id`):
   ```json
   {
     "verdict": "APPROVE",
     "review_path": "docs/reviews/2026-12-12_ticket-42_attempt-2_review.md",
     "blocking_count": 0,
     "summary": "Ownership check and 403 IDOR regression test verified; all Spec acceptance criteria satisfied."
   }
   ```
5. Python validates all `Quality` invariants (`APPROVE` with `blocking_count == 0`, distinct `conversation_id`, single-file write boundary), commits and pushes the Attempt 2 review report, removes **both** `in-progress` and `ready-for-agent` (preventing re-claim loops), and marks PR `#45` ready for **human merge**:
   ```bash
   gh issue edit 42 --remove-label in-progress --remove-label ready-for-agent
   gh pr ready 45
   gh pr comment 45 --body "Quality APPROVED on attempt 2/3. Review: docs/reviews/2026-12-12_ticket-42_attempt-2_review.md"
   ```

### Step 5: `Reflect` (Fresh Sandboxed `agy -p` on the Completed Cycle)

Python persists the pre-reflect Run Record (`final_status: "ready_for_human_merge"`, `reflect.status: "pending"`), updates `.aegis/locks/ticket-42.lock` to `stage: "reflect"`, and creates a clean temporary worktree `.aegis/worktrees/reflect-ticket-42/` off `origin/main` on a uniquely timestamped branch `aegis/reflect-ticket-42-20261212-190910`.

Python copies the pre-reflect Run Record and the Ticket's `docs/reviews/` reports into gitignored `.aegis/reflect-input/` inside the reflect worktree so sandboxed `Reflect` can read them without leaving the worktree, then invokes `agy --sandbox --mode auto` with `scripts/aegis_harness/schemas/reflect_result.schema.json`.

**`envelope["structured_output"]` returned by `Reflect`** (no agent commit):
```json
{
  "changes_proposed": true,
  "commit_message": "chore(reflect): require 403 IDOR tests on export endpoints",
  "files_changed": ["AGENTS.md"],
  "summary": "Added rule to AGENTS.md requiring an explicit cross-user 403 IDOR test for every resource-export endpoint."
}
```

- Before inspecting the worktree diff, Python deletes `.aegis/reflect-input/` (defense-in-depth alongside `.aegis/*`).
- Because `changes_proposed` is `true` and `git status --porcelain` is non-empty, Python commits via host (`4d80e11`), derives authoritative `files_changed` from `git diff --name-only origin/main..HEAD`, pushes `aegis/reflect-ticket-42-20261212-190910`, and opens **Draft PR `#46`** (`chore(reflect): learnings from 42`).
- If `changes_proposed` were `false` (or the worktree diff were empty), Python skips Draft PR creation, records `"no changes proposed"`, and deletes the temporary reflect worktree and branch.
- **Non-fatal guarantee**: Any failure inside `Reflect` records `reflect.status: "warning"` and `reflect.error` without failing or escalating PR `#45`.

### Step 6: Durable Run Record (`.aegis/runs/ticket-42.json`) & Cleanup

```json
{
  "ticket_id": "42",
  "slug": "ticket-42",
  "provider": "github",
  "spec": "docs/designs/user-export.md",
  "branch": "aegis/ticket-42",
  "pr_ref": "#45",
  "final_status": "ready_for_human_merge",
  "escalation_reason": null,
  "preserved_worktree": null,
  "started_at": "2026-12-12T19:00:02Z",
  "finished_at": "2026-12-12T19:09:44Z",
  "host_errors": [],
  "attempts": [
    {
      "attempt": 1,
      "execute": {
        "status": "completed",
        "commit_sha": "7a3f91d",
        "commit_message": "feat(export): add CSV export endpoint for user reports (#42)",
        "tests_command": "pytest tests/test_export.py",
        "tests_passed": true,
        "summary": "Implemented GET /api/reports/{id}/export CSV serializer and happy-path tests.",
        "conversation_id": "1ebb5c45-d0bc-4f26-a710-29436fdac7e4",
        "duration_seconds": 42.18,
        "num_turns": 6,
        "usage": { "input_tokens": 17439, "output_tokens": 1165, "thinking_tokens": 1119, "cache_read_tokens": 0, "total_tokens": 18604 },
        "error": null
      },
      "quality": {
        "verdict": "REQUEST_CHANGES",
        "blocking_count": 1,
        "review_path": "docs/reviews/2026-12-12_ticket-42_attempt-1_review.md",
        "commit_sha": "c19f02a",
        "summary": "[BLOCKER] Security/IDOR: export_report() in src/export.py:48 does not verify report.owner_id == current_user.id.",
        "conversation_id": "8b90e211-1102-4a20-90b7-112233445566",
        "duration_seconds": 28.4,
        "num_turns": 3,
        "usage": { "input_tokens": 9820, "output_tokens": 640, "thinking_tokens": 510, "cache_read_tokens": 0, "total_tokens": 10460 },
        "error": null
      }
    },
    {
      "attempt": 2,
      "execute": {
        "status": "completed",
        "commit_sha": "b9e41c2",
        "commit_message": "fix(export): enforce report ownership check with 403 IDOR test (#42)",
        "tests_command": "pytest tests/test_export.py",
        "tests_passed": true,
        "summary": "Added report.owner_id == current_user.id guard and 403 IDOR regression test.",
        "conversation_id": "3c44d809-8821-4c91-a210-998877665544",
        "duration_seconds": 31.05,
        "num_turns": 4,
        "usage": { "input_tokens": 12410, "output_tokens": 820, "thinking_tokens": 630, "cache_read_tokens": 0, "total_tokens": 13230 },
        "error": null
      },
      "quality": {
        "verdict": "APPROVE",
        "blocking_count": 0,
        "review_path": "docs/reviews/2026-12-12_ticket-42_attempt-2_review.md",
        "commit_sha": "e81d77b",
        "summary": "Ownership check and 403 IDOR regression test verified; all Spec acceptance criteria satisfied.",
        "conversation_id": "7f01a9c0-5501-4d88-b402-aabbccddeeff",
        "duration_seconds": 22.9,
        "num_turns": 2,
        "usage": { "input_tokens": 8910, "output_tokens": 410, "thinking_tokens": 390, "cache_read_tokens": 0, "total_tokens": 9320 },
        "error": null
      }
    }
  ],
  "reflect": {
    "status": "completed",
    "changes_proposed": true,
    "commit_sha": "4d80e11",
    "files_changed": ["AGENTS.md"],
    "draft_pr_ref": "#46",
    "reflect_branch": "aegis/reflect-ticket-42-20261212-190910",
    "summary": "Added rule to AGENTS.md requiring an explicit cross-user 403 IDOR test for every resource-export endpoint.",
    "conversation_id": "9a12e4b0-7712-4f90-8c33-1234567890ab",
    "duration_seconds": 19.6,
    "num_turns": 2,
    "usage": { "input_tokens": 6400, "output_tokens": 380, "thinking_tokens": 220, "cache_read_tokens": 0, "total_tokens": 6780 },
    "error": null
  }
}
```

Python removes the temporary reflect worktree and local reflect branch, removes `.aegis/worktrees/ticket-42/` and local branch `aegis/ticket-42` (remote branch stays open for PR `#45`), and removes `.aegis/locks/ticket-42.lock`. PR `#45` and Draft PR `#46` wait for human merge.

### Escalation Contrast (What Changes If Attempt 3 Still Fails)

If Attempt 3 still returned `REQUEST_CHANGES`:
1. `.aegis/worktrees/ticket-42` and branch `aegis/ticket-42` are **kept on disk** (not deleted).
2. Python persists the pre-reflect `.aegis/runs/ticket-42.json`:
   ```json
   "final_status": "escalated",
   "escalation_reason": "retry_budget_exhausted",
   "preserved_worktree": ".aegis/worktrees/ticket-42"
   ```
3. Python transitions GitHub Issue `#42` and posts the handoff summary:
   ```bash
   gh issue edit 42 --remove-label in-progress --remove-label ready-for-agent --add-label ready-for-human --add-label escalated
   gh issue comment 42 --body "Escalated (retry_budget_exhausted after 3/3 attempts).
   - Draft PR: #45
   - Latest review: docs/reviews/2026-12-12_ticket-42_attempt-3_review.md
   - Local worktree preserved at: .aegis/worktrees/ticket-42
   - Full Run Record: .aegis/runs/ticket-42.json"
   ```
4. While `.aegis/locks/ticket-42.lock` is still held (updated to `stage: "reflect"`), `Reflect` runs once against `.aegis/runs/ticket-42.json` to capture any steering-rule or skill gaps that caused the failure, and Python persists the final Run Record.
5. Python removes `.aegis/locks/ticket-42.lock` and exits with code `2` (in `run` mode).
