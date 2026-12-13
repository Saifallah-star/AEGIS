# AEGIS Automation Harness — Architecture & Walkthrough

This document explains how the **AEGIS Automation Harness** works, why specific architectural decisions were made, and walks through a complete low-level example of a single GitHub Issue moving from **Ready Ticket** to pull request.

> **Status**: Architecture & walkthrough guide (formal Spec lives in [GitHub Issue #5](https://github.com/Saifallah-star/AEGIS/issues/5), decomposed into Tickets `#6`–`#10`).
>
> **Canonical references**:
> - Formal Spec: [GitHub Issue #5](https://github.com/Saifallah-star/AEGIS/issues/5)
> - Domain vocabulary: [GLOSSARY.md](../GLOSSARY.md)
> - Manual AEGIS lifecycle: [docs/WORKFLOW.md](./WORKFLOW.md)
> - Architectural Decision Records: [ADR 0001](./adr/0001-local-dispatcher-harness.md) · [ADR 0002](./adr/0002-per-repo-backlog-provider.md) · [ADR 0003](./adr/0003-bounded-autofix-and-per-cycle-reflect.md)

---

## 1. What the Harness Is (and How It Coexists with Manual AEGIS)

AEGIS skills and subagents (`.agents/skills/` and `.agents/agents/`) are **manual and prompt-driven by default**. The **Harness** (`aegis-harness`) is an optional, portable Python 3 stdlib CLI installed alongside `.agents/` that chains **Execute → Quality → Reflect** deterministically across a repository's backlog without replacing or locking out manual work.

- **No stateful repo "mode"**: Whenever the Harness is not running, you use `agy` and all manual skills (`/tdd`, `/grill-with-docs`, `/implement`, `/code-review`, subagents) identically to today.
- **Process, not a lock**: Starting the Harness runs a local watcher/runner process; stopping it exits that process cleanly.

### How the Harness Differs from `/implement-spec`

[implement-spec](../.agents/skills/implement-spec/SKILL.md) already runs parallel tickets for one **Spec**, invokes `/code-review`, fixes blockers, and opens a PR. The Harness differs in **who enforces the loop and whether it survives unattended**:

| Dimension | `/implement-spec` (Manual Skill) | Automation **Harness** (`aegis-harness`) |
| :--- | :--- | :--- |
| **Orchestrator** | An LLM inside one active `agy` chat (stops if the chat closes or context degrades) | A deterministic **Python 3 stdlib CLI** spawning fresh `agy -p` subprocesses per stage |
| **Scope & PRs** | One **Spec** → merges its tickets into one integration branch and one PR | Entire backlog across Specs → claims each **Ready Ticket** into its own worktree, branch, and PR |
| **Quality loop** | Prompt-driven ("run `/code-review`, fix blockers, re-verify") | **Code-enforced**: fresh zero-context `agy -p`, schema-validated JSON verdict, hard **Retry Budget** (`N = 2`), and automatic **Escalation** |
| **Privilege boundary** | Chat agent runs git/PR commands directly | **Split-Privilege**: Python enforces the maintainer allowlist and owns `git push`/PR/tracker; `agy -p` runs inside `--sandbox` |
| **Post-run `Reflect`** | Not included (run `/retro` manually) | Runs **`Reflect` automatically** after every cycle and opens a draft PR only when concrete rule/skill edits exist |
| **Audit & crash safety** | Chat transcript only | Durable `.aegis/runs/` **Run Records**, PID/heartbeat locks, and preserved worktrees on crash or forced stop |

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
│             Host Python 3 Stdlib Dispatcher (aegis-harness)             │
│  • Polls backlog provider (GitHub Issues via `gh` OR Local Markdown)    │
│  • Enforces Ready Ticket gate + GitHub maintainer allowlist             │
│  • Manages PID/heartbeat locks (.aegis/locks/) & state (.aegis/state)   │
│  • Creates up to N isolated git worktrees (.aegis/worktrees/<ticket>)   │
│  • Owns ALL network mutations: `git push`, `gh pr`, tracker labels      │
│  • Validates stage JSON schemas & writes Run Records (.aegis/runs/)     │
└──────────┬────────────────────────┬────────────────────────┬────────────┘
           │                        │                        │
           ▼                        ▼                        ▼
┌─────────────────────┐  ┌─────────────────────┐  ┌───────────────────────┐
│  Execute (agy -p)   │  │  Quality (agy -p)   │  │  Reflect (agy -p)     │
│  --sandbox          │  │  FRESH ZERO-CONTEXT │  │  FRESH ZERO-CONTEXT   │
│  --mode auto        │  │  --sandbox          │  │  --sandbox            │
│  --json-schema      │  │  --mode auto        │  │  --mode auto          │
│                     │  │  --json-schema      │  │  --json-schema        │
│  Implements Ticket  │  │  Writes docs/reviews│  │  Reads Run Record &   │
│  via TDD; commits   │  │  Returns APPROVE or │  │  reviews; proposes    │
│  locally only       │  │  REQUEST_CHANGES    │  │  AGENTS.md/skill diff │
└──────────┬──────────┘  └──────────┬──────────┘  └───────────┬───────────┘
           │                        │                         │
           └──────────────┬─────────┘                         ▼
                          ▼                         Draft PR ONLY when
                Human-in-the-Loop                   concrete edits exist
                 PR Merge Gate                      (Human Merge Gate)
```

### Local Runtime Directory (Gitignored `.aegis/`)

| Path | Purpose |
| :--- | :--- |
| `.aegis/harness.json` | Per-repo Harness configuration created during `/aegis-setup` (provider, allowlist, concurrency `N`, retry budget, timeouts, optional network opt-in) |
| `.aegis/watcher.pid` | PID of the active watcher process so `stop` and `status` work from any terminal or `agy` chat |
| `.aegis/watcher.log` | Output log when running detached (`watch --detach` / `/harness watch`) |
| `.aegis/locks/<ticket>.lock` | Per-Ticket PID + heartbeat lockfile used to detect crashes/reboots |
| `.aegis/state.json` | Local runtime state (`in-progress`, `completed`, `escalated`, worktree/PR links) — keeps Local Markdown ticket files read-only |
| `.aegis/worktrees/<ticket>/` | Isolated git worktree per active Ticket (removed on clean completion; preserved on crash, `stop --force`, or **Escalation**) |
| `.aegis/runs/<ticket>.json` | Durable **Run Record** documenting every attempt, commit SHA, verdict, escalation reason, and `Reflect` outcome |

---

## 3. CLI Commands & Exit Semantics

The Harness is exposed both directly in bash and via a thin `/harness` skill inside `agy` chat:

| Command (Bash) | In-Chat Skill (`agy`) | Behavior |
| :--- | :--- | :--- |
| `aegis-harness watch [--detach]` | `/harness watch` | Polls for **Ready Tickets** and dispatches up to `N` parallel worktrees continuously until stopped. Foreground in bash by default; `/harness watch` launches `--detach` so chat control returns immediately. |
| `aegis-harness run [--ticket <id>]` | `/harness run [--ticket <id>]` | One-shot pass over currently unblocked **Ready Tickets** (or one specific Ticket for smoke-testing/re-running), then exits automatically when the queue is empty. |
| `aegis-harness status` | `/harness status` | Displays watcher state (`running` / `draining` / `stopped`), active worktrees, and any escalated Tickets. |
| `aegis-harness stop` (or 1st `Ctrl-C`) | `/harness stop` | **Graceful drain**: stops claiming new Ready Tickets immediately, lets in-flight runs finish cleanly, releases watcher PID, and exits. |
| `aegis-harness stop --force` (or 2nd `Ctrl-C`) | `/harness stop --force` | **Forced abort**: terminates active child `agy` processes immediately, clears locks, preserves git worktrees, and transitions interrupted Tickets to **Escalation** (`reason: "aborted_by_user"`). |

---

## 4. Why We Made Specific Decisions

Every major constraint in the Harness solves a concrete failure mode of unattended AI automation:

| Decision | Why We Chose It | Alternative Rejected & Risk Avoided | ADR |
| :--- | :--- | :--- | :--- |
| **Local Python 3 stdlib CLI (no external deps)** | Matches `scripts/validate_skills.py`, requires zero build/install tooling in target repos, and directly uses local credentials, `agy`, and git worktrees. | **GitHub Actions CI** adds runner timeouts, slower debugging, and higher CI secret/prompt-injection exposure. **Node/TS** adds package install overhead to every target repo. | [ADR 0001](./adr/0001-local-dispatcher-harness.md) |
| **Explicit process + `/harness` wrapper (no repo "mode")** | Manual skills stay available at all times; a reboot or terminal crash never wedges the repo in a locked "Harness mode". Dual bash + `/harness` UX supports both terminal and in-chat workflows. | **Stateful repo mode flag** breaks manual work after crashes. **Foreground-only inside `agy`** would block the chat turn so you couldn't type `/harness stop`. | [ADR 0001](./adr/0001-local-dispatcher-harness.md) |
| **Split-Privilege (`--sandbox --mode auto` for `agy`; Python owns push/PR/tracker)** | Even if a malicious Ticket triggers prompt injection during `Execute`, the sandboxed LLM cannot push arbitrary branches, close unrelated issues, or exfiltrate credentials. Per-repo opt-in still supports test suites that require network. | **Unrestricted `--dangerously-skip-permissions`** gives unattended agent sessions full host, network, and GitHub CLI write access. | [ADR 0001](./adr/0001-local-dispatcher-harness.md) |
| **Graceful drain + safe `--force` abort** | Draining avoids wasting tokens on mid-flight Tickets. When `--force` is needed, preserving the worktree and entering **Escalation** prevents silent loss of partial commits or collisions with half-pushed draft PRs. | **Auto-resetting aborted Tickets to `ready-for-agent` and deleting worktrees** destroys partial work and leaves orphaned remote draft PRs. | [ADR 0001](./adr/0001-local-dispatcher-harness.md) |
| **Human-in-the-loop PR merge boundary** | Caps blast radius of any defect missed by `Quality` while keeping review fast via structured `docs/reviews/` reports and concise Run Record summaries. | **Auto-merge on green** turns any missed security or spec-drift bug directly into a `main` regression. | [ADR 0001](./adr/0001-local-dispatcher-harness.md) |
| **Per-repo backlog provider + read-only Local Markdown** | Lets target repos choose GitHub Issues or offline Local Markdown during `/aegis-setup`. Storing transient state in `.aegis/state.json` keeps parallel worktrees conflict-free and avoids dirtying the developer's main working tree. | **Mutating Ticket markdown files during parallel runs** causes git merge conflicts across worktrees or dirties uncommitted changes in the main repo. | [ADR 0002](./adr/0002-per-repo-backlog-provider.md) |
| **Maintainer allowlist + strict Ready Ticket gate** | Prevents untrusted actors on public repos from triggering autonomous runs and stops parallel workers from implementing blocked downstream Tickets prematurely. | **Trusting any `ready-for-agent` label without actor or dependency checks** invites prompt injection and wasted work on unready prerequisites. | [ADR 0002](./adr/0002-per-repo-backlog-provider.md) |
| **JSON-schema verdicts + separate Retry Budget vs. immediate Escalation** | Native `agy -p --output-format json --json-schema` eliminates brittle regex parsing over prose. Reserving the **Retry Budget** strictly for genuine `Quality` `REQUEST_CHANGES` prevents burning 3× quota on timeouts or broken CLI runs. | **Regex-parsing markdown** risks misclassifying a broken review as `APPROVE`. **Retrying timeouts** burns quota on hung test suites. | [ADR 0003](./adr/0003-bounded-autofix-and-per-cycle-reflect.md) |
| **Per-cycle `Reflect` draft PRs with no-op suppression** | Captures learnings from both smooth and escalated runs immediately, while skipping draft PR creation when no concrete `AGENTS.md`/skill edit is proposed—preventing empty PR churn. | **Always opening a draft PR** spams empty PRs on clean runs. **Post-merge-only `Reflect`** misses learnings from escalated/abandoned runs. | [ADR 0003](./adr/0003-bounded-autofix-and-per-cycle-reflect.md) |

---

## 5. Bounded Auto-Fix Loop & Automatic Escalation

### Loop Timeline (Default Retry Budget `N = 2` → 3 Total Attempts)

```text
Ticket claimed (worktree created, PID/heartbeat lock written)
  │
  ▼
[Attempt 1] Execute (sandboxed agy -p) ──▶ commits code ──▶ Python pushes Draft PR
  │
  ▼
[Attempt 1] Quality (fresh zero-context agy -p + JSON schema)
  ├─▶ verdict: "APPROVE" (blocking_count: 0) ──▶ Mark PR ready ──▶ Reflect ──▶ Done
  ├─▶ timeout / crash / invalid JSON         ──▶ IMMEDIATE ESCALATION (0 retries burned)
  └─▶ verdict: "REQUEST_CHANGES"             ──▶ Retry 1 of 2 (passes review_path to Execute)
        │
        ▼
[Attempt 2] Execute fixes findings ──▶ Python pushes ──▶ fresh Quality
  ├─▶ "APPROVE"         ──▶ Mark PR ready ──▶ Reflect ──▶ Done
  └─▶ "REQUEST_CHANGES" ──▶ Retry 2 of 2 (passes new review_path to Execute)
        │
        ▼
[Attempt 3] Execute fixes findings ──▶ Python pushes ──▶ fresh Quality
  ├─▶ "APPROVE"         ──▶ Mark PR ready ──▶ Reflect ──▶ Done
  └─▶ "REQUEST_CHANGES" ──▶ Retry Budget exhausted (0 left) ──▶ AUTOMATIC ESCALATION
```

### All Escalation Triggers

| Trigger | Retries Consumed | `escalation_reason` in Run Record |
| :--- | :--- | :--- |
| `Quality` returns `REQUEST_CHANGES` after all `N` retries | Exhausted (3 attempts) | `retry_budget_exhausted` |
| `Execute` or `Quality` hits `--print-timeout` | 0 (immediate) | `stage_timeout` |
| `agy -p` exits non-zero or returns malformed/contradictory JSON | 0 (immediate) | `invalid_stage_output` |
| Watcher restarts and finds a lockfile whose PID is dead (crash/reboot) | 0 (immediate) | `stale_lock_crash` |
| User runs `aegis-harness stop --force` while Ticket is mid-flight | 0 (immediate) | `aborted_by_user` |

### What Automatic Escalation Does (5 Deterministic Steps)

1. **Halts retries permanently** so the watcher never loops on the Ticket again.
2. **Preserves the git worktree and branch** so the developer can inspect or finish the work manually without data loss.
3. **Clears the active PID lock** (`.aegis/locks/<ticket>.lock`).
4. **Finalizes the Run Record** (`.aegis/runs/<ticket>.json`) with every attempt, commit SHA, review path, verdict, and exact `escalation_reason`.
5. **Hands off to the human**:
   - **GitHub Issues**: removes `in-progress` and `ready-for-agent`, adds `ready-for-human`, and posts a concise comment with the draft PR link, latest review path, escalation reason, and preserved local worktree path.
   - **Local Markdown**: writes `status: "escalated"`, reason, and worktree path into `.aegis/state.json` (surfaced by `aegis-harness status`).
   - Runs `Reflect` once on the escalated Run Record (opening a draft PR only if concrete rule/skill improvements are proposed).

---

## 6. Low-Level Walkthrough: GitHub Issue `#42`

This trace follows a single GitHub Issue from discovery to PR creation (passing on Attempt 2 after one `Quality` rejection), followed by the exact diff if Attempt 3 had escalated instead.

### Step 0: Repo Config & Ready Ticket Gate

**`.aegis/harness.json`**:
```json
{
  "provider": "github",
  "maintainers": ["Saifallah-star"],
  "max_parallel_worktrees": 2,
  "retry_budget": 2,
  "poll_interval_seconds": 30,
  "allow_network_in_execute": false,
  "timeouts": { "execute": "20m", "quality": "10m", "reflect": "5m" }
}
```

**GitHub Issue `#42`**:
- **Title**: `Add CSV export endpoint for user reports`
- **Labels**: `ready-for-agent` (applied by `Saifallah-star`)
- **Body**:
  ```markdown
  Spec: docs/designs/user-export.md
  Blocked by: #40, #41

  ## Acceptance Criteria
  - GET /api/reports/{id}/export returns CSV for the owning user only
  - Returns 403 for non-owners
  ```

Python evaluates the **Ready Ticket** gate via `gh`:
1. `ready-for-agent` present, and neither `in-progress` nor `ready-for-human` present → **pass**
2. Issue timeline confirms `ready-for-agent` was applied by `Saifallah-star` ∈ `maintainers` → **pass**
3. `docs/designs/user-export.md` exists on `main` → **pass**
4. `#40` and `#41` are `CLOSED` → **pass**

### Step 1: Claim, Lockfile & Isolated Worktree (Python Host)

```bash
gh issue edit 42 --add-label in-progress
git worktree add -b aegis/ticket-42 .aegis/worktrees/ticket-42 origin/main
```

**`.aegis/locks/ticket-42.lock`** (heartbeat updated periodically while active):
```json
{
  "ticket_id": "42",
  "watcher_pid": 18422,
  "stage": "execute",
  "attempt": 1,
  "branch": "aegis/ticket-42",
  "worktree_path": ".aegis/worktrees/ticket-42",
  "started_at": "2026-12-12T19:00:02Z",
  "heartbeat_at": "2026-12-12T19:00:02Z"
}
```

### Step 2: Attempt 1 — `Execute` (Sandboxed `agy -p`)

Python invokes `agy -p` inside `.aegis/worktrees/ticket-42` with `--sandbox --mode auto` (no network or GitHub credentials):

```bash
agy -p "Implement Ticket #42 following /tdd and /codebase-design.
Spec: docs/designs/user-export.md
Ticket body: <issue #42 body>
Commit your verified changes locally on the current branch. Do NOT push or open a PR." \
  --sandbox \
  --mode auto \
  --print-timeout 20m \
  --output-format json \
  --json-schema .aegis/schemas/execute_result.schema.json
```

**Schema-validated JSON returned by `Execute`**:
```json
{
  "status": "completed",
  "commit_sha": "7a3f91d",
  "tests_command": "pytest tests/test_export.py",
  "tests_passed": true,
  "summary": "Implemented GET /api/reports/{id}/export CSV serializer and happy-path tests."
}
```

**Split-Privilege handoff (Python host pushes and opens Draft PR `#45`)**:
```bash
git -C .aegis/worktrees/ticket-42 push -u origin aegis/ticket-42
gh pr create --draft --base main --head aegis/ticket-42 \
  --title "feat: add CSV export endpoint (#42)" \
  --body "Closes #42
Spec: docs/designs/user-export.md

(Draft — awaiting Quality stage)"
```

### Step 3: Attempt 1 — `Quality` (Fresh Zero-Context `agy -p`)

Python invokes a **fresh** `agy -p` (no `-c`/`--resume`, zero conversation history from `Execute`):

```bash
agy -p "Run /code-review and /security-audit on origin/main...HEAD against Spec docs/designs/user-export.md and Ticket #42.
Write the full report to docs/reviews/2026-12-12_ticket-42_attempt-1_review.md." \
  --sandbox \
  --mode auto \
  --print-timeout 10m \
  --output-format json \
  --json-schema .aegis/schemas/quality_verdict.schema.json
```

**`.aegis/schemas/quality_verdict.schema.json`**:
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

**JSON returned by `Quality` (Attempt 1)**:
```json
{
  "verdict": "REQUEST_CHANGES",
  "review_path": "docs/reviews/2026-12-12_ticket-42_attempt-1_review.md",
  "blocking_count": 1,
  "summary": "[BLOCKER] Security/IDOR: export_report() in src/export.py:48 does not verify report.owner_id == current_user.id."
}
```

**Python deterministic validation**:
1. Output matches `quality_verdict.schema.json` → **pass**
2. `docs/reviews/2026-12-12_ticket-42_attempt-1_review.md` exists on disk → **pass**
3. `verdict == "REQUEST_CHANGES"` and `blocking_count >= 1` → **pass**
4. Retries used `0 < retry_budget (2)` → **route back to `Execute` (Attempt 2)**

### Step 4: Attempt 2 (Retry 1 of 2) — Fix, Push & Fresh `Quality`

1. Python invokes `Execute` in `.aegis/worktrees/ticket-42` pointing directly at `docs/reviews/2026-12-12_ticket-42_attempt-1_review.md`.
2. `Execute` adds the ownership check and a 403 IDOR regression test, commits `b9e41c2`, and returns `execute_result` JSON (`tests_passed: true`).
3. Python pushes `aegis/ticket-42` to `origin`.
4. Python spawns a fresh zero-context `Quality` `agy -p`:
   ```json
   {
     "verdict": "APPROVE",
     "review_path": "docs/reviews/2026-12-12_ticket-42_attempt-2_review.md",
     "blocking_count": 0,
     "summary": "Ownership check and 403 IDOR regression test verified; all Spec acceptance criteria satisfied."
   }
   ```
5. Python validates `verdict == "APPROVE"` and `blocking_count == 0`, then marks PR `#45` ready for **human merge**:
   ```bash
   gh pr ready 45
   gh pr comment 45 --body "Quality APPROVED on attempt 2/3. Review: docs/reviews/2026-12-12_ticket-42_attempt-2_review.md"
   ```

### Step 5: `Reflect` (Fresh `agy -p` on the Completed Cycle)

Python creates a clean temporary worktree off `origin/main` (`aegis/reflect-ticket-42`) and passes the Run Record and review reports to `Reflect`:

```json
{
  "changes_proposed": true,
  "commit_sha": "4d80e11",
  "files_changed": ["AGENTS.md"],
  "summary": "Added rule to AGENTS.md requiring an explicit cross-user 403 IDOR test for every resource-export endpoint."
}
```

- Because `changes_proposed` is `true` and `git diff origin/main..HEAD` is non-empty, Python pushes `aegis/reflect-ticket-42` and opens **Draft PR `#46`** (`chore(reflect): learnings from ticket #42`).
- If `changes_proposed` were `false` (no concrete edits), Python skips opening a draft PR and records `"no changes proposed"`.

### Step 6: Durable Run Record (`.aegis/runs/ticket-42.json`) & Cleanup

```json
{
  "ticket_id": "42",
  "provider": "github",
  "spec": "docs/designs/user-export.md",
  "branch": "aegis/ticket-42",
  "pr_number": 45,
  "final_status": "ready_for_human_merge",
  "escalation_reason": null,
  "started_at": "2026-12-12T19:00:02Z",
  "finished_at": "2026-12-12T19:09:44Z",
  "attempts": [
    {
      "attempt": 1,
      "execute": {
        "status": "completed",
        "commit_sha": "7a3f91d",
        "tests_passed": true
      },
      "quality": {
        "verdict": "REQUEST_CHANGES",
        "blocking_count": 1,
        "review_path": "docs/reviews/2026-12-12_ticket-42_attempt-1_review.md"
      }
    },
    {
      "attempt": 2,
      "execute": {
        "status": "completed",
        "commit_sha": "b9e41c2",
        "tests_passed": true
      },
      "quality": {
        "verdict": "APPROVE",
        "blocking_count": 0,
        "review_path": "docs/reviews/2026-12-12_ticket-42_attempt-2_review.md"
      }
    }
  ],
  "reflect": {
    "status": "completed",
    "changes_proposed": true,
    "draft_pr_number": 46,
    "files_changed": ["AGENTS.md"]
  }
}
```

Python removes `.aegis/locks/ticket-42.lock` and removes `.aegis/worktrees/ticket-42/`. PR `#45` and Draft PR `#46` wait for human merge.

### Escalation Contrast (What Changes If Attempt 3 Still Fails)

If Attempt 3 still returned `REQUEST_CHANGES`:
1. `.aegis/runs/ticket-42.json` records:
   ```json
   "final_status": "escalated",
   "escalation_reason": "retry_budget_exhausted",
   "preserved_worktree": ".aegis/worktrees/ticket-42"
   ```
2. `.aegis/worktrees/ticket-42` is **kept on disk** (not deleted), while `.aegis/locks/ticket-42.lock` is removed.
3. Python transitions GitHub Issue `#42` and posts the handoff summary:
   ```bash
   gh issue edit 42 --remove-label in-progress --remove-label ready-for-agent --add-label ready-for-human
   gh issue comment 42 --body "Escalated (retry_budget_exhausted after 3/3 attempts).
   - Draft PR: #45
   - Latest review: docs/reviews/2026-12-12_ticket-42_attempt-3_review.md
   - Local worktree preserved at: .aegis/worktrees/ticket-42
   - Full Run Record: .aegis/runs/ticket-42.json"
   ```
4. `Reflect` runs once on `.aegis/runs/ticket-42.json` to capture any steering-rule or skill gaps that caused the failure.
