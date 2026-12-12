# Spec: AEGIS Automation Harness

> **Status**: Published Spec (Goldfish-Audited · [Issue #5](https://github.com/Saifallah-star/AEGIS/issues/5))
> **Domain Glossary**: [GLOSSARY.md](../../GLOSSARY.md)
> **Governing ADRs**: [ADR 0001](../adr/0001-local-dispatcher-harness.md) · [ADR 0002](../adr/0002-per-repo-backlog-provider.md) · [ADR 0003](../adr/0003-bounded-autofix-and-per-cycle-reflect.md)
> **Architecture Guide**: [docs/HARNESS.md](../HARNESS.md)

---

## Problem Statement

Developers using AEGIS today can run structured workflows (`/grill-with-docs`, `/to-spec`, `/to-tickets`, `/implement-spec`, `/code-review`, `/retro`), but every stage requires a human to keep an interactive `agy` chat session open, manually shepherd tickets across stages, and rely on prompt compliance rather than deterministic code to enforce quality gates.

This creates five concrete operational gaps:

1. **Fragile unattended execution**: Chat-driven orchestration stops if the terminal closes, a session hits context limits, or the machine reboots, leaving half-finished branches with no crash recovery or durable audit trail.
2. **Unenforced quality and retry discipline**: Prompt-driven review loops cannot guarantee true zero-context isolation for review, parse brittle markdown verdicts safely, or cap token burn when a review fails repeatedly or an agent subprocess hangs.
3. **Excessive privilege in unattended runs**: Running an autonomous LLM session directly with host credentials and unrestricted git/GitHub CLI access exposes the repository to prompt-injection attacks from untrusted issue bodies or runaway branch/tracker mutations.
4. **Backlog lock-in and worktree collisions**: Teams using GitHub Issues need maintainer-only authorization and dependency gating before autonomous dispatch, while solo or offline repos using local markdown tickets suffer git merge conflicts or dirty working trees if parallel agents mutate ticket files directly.
5. **Missing continuous learning**: Without an automated post-cycle retrospective, recurring review findings and failed sessions rarely feed back into steering rules, skills, or automated checks.

---

## Solution

Deliver the **AEGIS Automation Harness** (`aegis-harness`), a portable Python 3.10+ standard-library CLI and thin `/harness` in-chat skill installed into target repositories via `/aegis-setup`.

The **Harness** runs as an explicit local host process — never a stateful repository "mode" — so developers retain unrestricted manual access to `.agents/skills/` and `.agents/agents/` whenever the Harness is not running. When started (`watch` for continuous polling or `run` for a one-shot pass), the Python host deterministically polls the repository's configured backlog provider (GitHub Issues or Local Markdown), enforces the strict **Ready Ticket** gate, claims up to `N` unblocked Tickets into isolated git worktrees, and orchestrates three schema-validated `agy -p` stages under a strict Split-Privilege model where the Python host exclusively performs all `git commit`, `git push`, PR, and tracker mutations while `agy -p` operates inside `--sandbox --mode auto`:

1. **Execute**: Runs inside a sandboxed `agy -p` session scoped to the Ticket's git worktree, implementing the Ticket via TDD and running tests without needing write access to `.git/`. The Python host validates the worktree diff, creates the git commit, pushes the branch, and opens/updates a Draft PR (or records the local branch on Local Markdown repositories).
2. **Quality**: Runs in a guaranteed fresh, zero-context `agy -p` session (programmatically verified via distinct session IDs), writes a single structured review report under `docs/reviews/` without touching any other file or creating commits, and returns a schema-validated JSON verdict (`APPROVE` or `REQUEST_CHANGES`). Python validates every invariant, commits the review report, and on `APPROVE` marks the PR ready for human merge (removing `ready-for-agent` and `in-progress`). On `REQUEST_CHANGES`, Python loops back to `Execute` up to the configured **Retry Budget** (default `N = 2`, 3 total attempts). Timeouts, crashes, malformed outputs, host command failures, dead-PID locks on restart, or forced user aborts skip retries and immediately enter **Escalation**, preserving the worktree for human inspection.
3. **Reflect**: Runs automatically after every completed or naturally escalated cycle in a fresh temporary worktree off the base branch, reading copied **Run Record** and review inputs from gitignored `.aegis/reflect-input/`. Python validates and commits any concrete edits and opens a dedicated Draft PR targeting steering rules, skills, or checks (or keeps a local reflect branch on Local Markdown repos) **only when concrete edits exist**.

Human developers remain the mandatory merge gate for every Ticket PR and every `Reflect` Draft PR.

---

## User Stories

1. As a developer, I want to use all existing manual AEGIS skills and subagents identically to today whenever the Harness is not running, so that adopting automation never locks me out of interactive workflows.
2. As a developer, I want to install and configure the Harness per repository during `/aegis-setup`, so that each repo can choose its own backlog provider, maintainer allowlist, concurrency limit, retry budget, and timeouts without global background service state.
3. As a developer, I want the Harness to require only Python 3.10+ standard library plus the existing `agy`, `git`, and (for GitHub repos) `gh` CLIs, so that adopting the repo template kit requires zero third-party package installations or build steps.
4. As a developer, I want to run `aegis-harness watch` in bash for continuous foreground polling of **Ready Tickets**, so that I can observe live dispatch logs and stop it with `Ctrl-C`.
5. As a developer, I want to run `aegis-harness watch --detach` (and `/harness watch` inside `agy` chat), so that the watcher runs in the background logging to `.aegis/watcher.log` while my chat session returns control immediately.
6. As a developer, I want to run `aegis-harness run` (or `/harness run`) as a one-shot pass over currently unblocked **Ready Tickets**, so that the Harness processes available work in waves until the ready queue is empty and exits automatically.
7. As a developer, I want to run `aegis-harness run --ticket <id>` (or `/harness run --ticket <id>`), so that I can test, smoke-check, or re-run a single specific Ticket on demand without starting a continuous watcher.
8. As a developer, I want to run `aegis-harness status` (or `/harness status`) from any terminal or `agy` chat, so that I can inspect whether the watcher is `running`, `draining`, or `stopped`, which worktrees and heartbeats are active, and which Tickets are in **Escalation**.
9. As a developer, I want `aegis-harness stop` (or `/harness stop`, or a first `Ctrl-C`) to drain gracefully — immediately stopping new claims while letting in-flight Tickets finish cleanly — and return promptly from the CLI so chat never blocks, so that I never waste tokens or leave half-baked edits when pausing work.
10. As a developer, I want `aegis-harness stop --force` (or `/harness stop --force`, or a second `Ctrl-C`) to immediately terminate active child `agy` process groups, clear locks, preserve git worktrees, and move interrupted `Execute`/`Quality` Tickets to **Escalation** with reason `aborted_by_user` (without escalating PRs already approved and running `Reflect`), so that I have an immediate emergency brake that never destroys partial work.
11. As a developer, I want the Harness to refuse starting a second concurrent watcher in the same repository when an active watcher PID is already alive, so that duplicate dispatchers cannot race on the same backlog.
12. As a repository maintainer on GitHub, I want the Harness to verify (case-insensitively) that the most recent `ready-for-agent` label event was performed by a GitHub user in my configured `maintainers` allowlist before claiming an issue, so that untrusted users on public repositories cannot trigger autonomous code execution via prompt injection.
13. As a repository maintainer on GitHub, I want the Harness to fail closed at startup if `provider` is `github` and `maintainers` is empty, `origin` is missing, git identity is unconfigured, or `gh auth status` fails, so that misconfiguration never opens an authorization hole or fails mid-run.
14. As a developer, I want the Harness to verify that every candidate Ticket links to an existing **Spec** inside the repository and has zero open `blocked-by` dependencies before claiming it, so that concurrent execution slots never build unapproved work or start downstream Tickets prematurely.
15. As a GitHub user, I want the Harness to check both native GitHub issue dependencies and body `Blocked by: #N` references, so that dependency gating works whether or not native issue dependencies are enabled on the repo.
16. As a solo or offline developer, I want a Local Markdown backlog provider that reads Tickets from `.scratch/<feature-slug>/issues/<NN>-<slug>.md` strictly read-only without mutating those markdown files during Harness runs, so that parallel worktrees never hit git merge conflicts and my main working tree stays clean.
17. As a Local Markdown developer, I want the Harness to automatically detect when I have merged a `ready_for_human_merge` Ticket branch into my base branch (`git merge-base --is-ancestor`) and transition its `.aegis/state.json` status to `completed`, so that downstream `blocked-by` Tickets unblock automatically without manually editing markdown files.
18. As an offline developer without a configured `origin` remote, I want the Harness to branch from my local base branch, never invoke `gh` or `git push`, preserve verified Ticket branches locally, and record branch metadata in `.aegis/state.json` and the **Run Record**, so that the full `Execute → Quality → Reflect` workflow works completely offline.
19. As a developer, I want the Harness to dispatch up to `N` unblocked **Ready Tickets** concurrently in separate git worktrees under `.aegis/worktrees/`, so that independent vertical slices progress in parallel without stepping on each other's files, branches, or `.aegis/state.json` updates.
20. As a security-conscious maintainer, I want a Split-Privilege model where `Execute`, `Quality`, and `Reflect` run inside `agy -p --sandbox --mode auto` (where `.git/` stays read-only) while the Python host exclusively performs `git commit`, `git push`, PR creation/updates, and tracker mutations, so that a compromised or prompt-injected agent session cannot tamper with `.git/hooks`, push arbitrary branches, mutate unrelated issues, or exfiltrate credentials.
21. As a developer whose test suite requires local or remote network calls, I want an explicit per-repo opt-in flag (`allow_network_in_execute`) that relaxes `--sandbox` only for `Execute` while keeping `Quality`, `Reflect`, and host-owned commit/PR/tracker operations unchanged, so that network-dependent tests can run without weakening review isolation.
22. As a developer, I want every `Execute`, `Quality`, and `Reflect` invocation to use native `agy -p --output-format json --json-schema <schema>` with a configurable per-stage `--print-timeout`, so that stage routing relies on deterministic schema-validated JSON rather than brittle regex parsing of markdown prose.
23. As a developer, I want the Python host to programmatically verify that `Quality` ran in a fresh session whose `conversation_id` differs from every prior `Execute` attempt for that Ticket, so that zero-context review isolation is guaranteed in code rather than assumed by convention.
24. As a developer, I want the Python host to validate `Quality` semantic invariants — `review_path` is a non-symlink file inside `<worktree>/docs/reviews/`, is the sole new/modified file written during the current `Quality` attempt, `Quality` created no commits, `APPROVE` has `blocking_count == 0`, and `REQUEST_CHANGES` has `blocking_count >= 1` — so that a stale, broken, or contradictory review can never be misclassified as an approval.
25. As a developer, I want genuine `Quality` `REQUEST_CHANGES` verdicts to route back into `Execute` with the exact review report path up to my configured **Retry Budget** (default `2`, giving 3 total attempts), rejecting no-op retries that produce zero file changes, so that review-identified defects get fixed automatically without infinite loops.
26. As a developer, I want stage timeouts (`finished_reason == "print_timeout"` / exit code `3` / host watchdog), non-zero `agy` exits, malformed/contradictory JSON, failed/blocked `Execute` runs, and host `git`/`gh` failures to bypass the **Retry Budget** and transition immediately to **Escalation**, so that hung test suites or broken CLI invocations never burn 3× token quota.
27. As a developer, I want automatic **Escalation** to halt retries permanently, clear the active Ticket lock after any eligible `Reflect` completes, preserve the git worktree and branch on disk, finalize the **Run Record** with the exact `escalation_reason`, and notify me via GitHub (`ready-for-human` label + handoff comment) or `.aegis/state.json` (`status: "escalated"`), so that I can inspect and finish the work manually with zero lost progress.
28. As a developer, I want the Harness to detect dead-PID lockfiles left behind by a machine crash or reboot on its next startup (under an inter-process lock to avoid duplicate escalations), immediately transition interrupted `Execute`/`Quality` Tickets to **Escalation** (`stale_lock_crash`) while preserving their worktrees, and recover crashed post-`APPROVE` `Reflect` runs without escalating the approved PR.
29. As a developer, I want `Execute` Attempt 1 on GitHub repos to open a Draft PR and retry attempts to push remediation commits to the same Draft PR, with Python removing both `in-progress` and `ready-for-agent` and marking the PR ready for human merge only after a validated `Quality` `APPROVE`, so that approved Tickets are never re-claimed in an infinite loop.
30. As a developer, I want the Harness to never auto-merge any PR, so that a human always makes the final merge decision on both Ticket PRs and `Reflect` Draft PRs.
31. As a developer, I want `Reflect` to run automatically in a clean temporary worktree after every completed or naturally escalated Ticket cycle, reading copied **Run Record** and `docs/reviews/` inputs from gitignored `.aegis/reflect-input/`, so that learnings from both smooth runs and failures are captured immediately without exposing the main repo to the sandbox.
32. As a developer, I want `Reflect` to open a dedicated Draft PR (or preserve a uniquely named local reflect branch on Local Markdown repos) **only when concrete edits exist** outside `.aegis/`, and skip PR creation with `"no changes proposed"` on clean no-op cycles, so that smooth runs never spam empty PRs.
33. As a developer, I want failures inside `Reflect` (timeout, crash, invalid JSON, or forced abort after `APPROVE`) to record a warning in the **Run Record** without failing or escalating an already-approved Ticket PR, so that retrospective hiccups never block code delivery.
34. As a developer, I want every Ticket lifecycle persisted as a durable JSON **Run Record** under gitignored `.aegis/runs/` (archiving prior records on re-runs instead of overwriting) capturing attempt commits, review paths, verdicts, session IDs, durations, token usage, escalation reasons, and `Reflect` outcomes, with a concise summary posted to the PR/Ticket.
35. As a developer, I want the Harness to refuse overwriting an existing branch or worktree when claiming a Ticket, instead entering **Escalation** (`worktree_conflict`), so that manual edits left in an existing branch or preserved worktree are never silently destroyed.

---

## Implementation Decisions

This section uses the vocabulary from [GLOSSARY.md](../../GLOSSARY.md) and the `codebase-design` skill (**Module**, **Interface**, **Implementation**, **Depth**, **Seam**, **Adapter**). Internal Python package layout is intentionally omitted so implementation structure remains flexible; external runtime contracts, launcher conventions, schemas, and repository paths are specified explicitly.

### 1. Packaging, Runtime Requirements & Module Architecture

- **Runtime requirement**: **Python 3.10+** standard library only (zero third-party pip packages, zero build step), plus local `git`, `agy`, and (for `provider == "github"`) `gh` CLIs on POSIX (Linux/macOS).
- **External CLI entrypoint**: The repo template kit installs an executable launcher at `./scripts/aegis-harness` (optional `PATH` symlink `aegis-harness` configured during `/aegis-setup`). The thin `/harness` skill resolves `aegis-harness` on `PATH` and falls back to `./scripts/aegis-harness`.
- **Stage JSON schemas**: Stored inside the installed kit alongside the launcher and passed as `--json-schema <path>` (verified in our live prototype to be read by the `agy` host CLI prior to sandboxing).

The Harness is structured as a small set of **deep modules** with narrow interfaces behind two external seams:

1. **Dispatcher & CLI Module** _(top-level public seam and user entry point)_:
   - **Interface**: Exposes four subcommands — `watch [--detach]`, `run [--ticket <id>]`, `stop [--force]`, and `status` — plus programmatic Python entrypoints invoked by tests.
   - **CLI Exit Codes**:
     - `0`: Clean success (`run` drained queue with zero escalations, `run --ticket` succeeded, `watch` drained cleanly, `stop` signaled or watcher already stopped, `status` printed).
     - `1`: Configuration, preflight, CLI usage, duplicate watcher, or `--ticket <id>` not found / failed Ready Ticket gate.
     - `2`: `run` or `run --ticket` completed with one or more Tickets entering **Escalation**.
   - **Responsibilities**: Validates `.aegis/harness.json` and runs provider startup preflight, acquires/verifies the single-watcher PID file (for `watch`), executes inter-process-locked startup crash recovery, handles non-racy graceful drain vs. forced abort, dispatches up to `max_parallel_worktrees` concurrent execution slots (draining waves until empty for `run`), and renders human-readable `status`.
   - **Coexistence guarantee**: Writes no persistent "mode" flag anywhere in tracked repo files. Stopping the process leaves manual `.agents/` skills immediately usable.

2. **Ticket Lifecycle Orchestrator Module** _(core state machine)_:
   - **Interface**: Accepts a claimed `ReadyTicket`, configuration, a `BacklogProvider` adapter, a `WorkspaceManager` instance, and a `StageRunner` adapter; executes the bounded `Execute → Quality → Reflect` state machine and returns a finalized `RunRecord`.
   - **Responsibilities**: Owns attempt counting against `retry_budget`, host-owned `git commit` / `git push` / PR handoffs, zero-context `conversation_id` enforcement, semantic validation of every stage output, deterministic **Escalation**, `Run Record` archiving/persistence, and cleanup of worktrees/locks according to terminal state.

3. **Backlog Provider Seam** _(external seam with two v1 production adapters)_:
   - **Interface**: Narrow 6-operation contract:
     - `list_ready_tickets(base_ref, ticket_id=None)` → reconciles Local Markdown completions if applicable, evaluates all readiness/allowlist/Spec/`blocked-by` gates, and returns deterministically ordered **Ready Tickets**.
     - `claim_ticket(ticket)` → marks the Ticket in progress (GitHub `labels.in_progress` or `.aegis/state.json` `in_progress`).
     - `publish_draft_pr(ticket, branch, base_branch, attempt_summary)` → opens or updates Draft PR on GitHub and returns PR reference (returns `None` on Local Markdown).
     - `mark_ready_for_human(ticket, pr_ref, branch, head_sha, review_path, attempt, max_attempts, summary)` → on GitHub, removes **both** `labels.in_progress` and `labels.ready`, runs `gh pr ready`, and posts concise approval comment; on Local Markdown, sets `.aegis/state.json` status to `ready_for_human_merge` with `branch` and `head_sha`.
     - `escalate_ticket(ticket, reason, run_record_path, worktree_path, pr_ref, latest_review_path)` → performs provider-specific human handoff.
     - `publish_reflect_pr(ticket, branch, base_branch, summary, files_changed)` → opens a Draft PR for `Reflect` edits on GitHub (or records `reflect_branch` in `.aegis/state.json` on Local Markdown).
   - **Adapters**:
     - **GitHub Issues Adapter** (uses injected `CommandRunner` to call `gh`).
     - **Local Markdown Adapter** (reads `<local_tickets_dir>` Ticket files strictly read-only; never calls `gh` or `git push`; writes runtime state exclusively to `.aegis/state.json`).

4. **Workspace, Lock & State Module** _(real local git & filesystem manager)_:
   - **Interface**: Manages git base-ref resolution (online `origin/<base>` vs. offline `<base>`), serialized `git fetch`, isolated worktree creation/cleanup under `.aegis/worktrees/`, host-owned `git add` / `git commit` / `git push`, git diff/cleanliness verification, atomic per-Ticket lockfiles under `.aegis/locks/` with background `heartbeat_at` updates, POSIX `fcntl.flock` coordination on `.aegis/state.lock` and `.aegis/git.lock`, PID liveness checks, watcher PID/drain/force signaling, and atomic JSON persistence (`write-temp + os.replace`) for `.aegis/state.json` and `.aegis/runs/<slug>.json`.

5. **Stage Runner & Schema Validator Module** _(external seam wrapping `agy -p`)_:
   - **Interface**: `run_stage(stage, worktree_path, prompt, schema_path, timeout, sandboxed)` → invokes `agy -p` via the injected `CommandRunner` using argv lists (never `shell=True`), parses the outer JSON envelope, classifies `stage_timeout` vs. `invalid_stage_output`, validates `structured_output` using a Python stdlib schema validator (supporting `type` including union lists like `["string", "null"]`, rejecting Python `bool` for `"integer"`, checking `required`, `enum`, `minLength`, `minimum`, `items`, `additionalProperties: false`), and returns a typed `StageOutcome`.

6. **Command Runner Seam** _(single subprocess injection seam for external CLIs)_:
   - **Interface**: Runs external commands (`agy`, `gh`) via argv arrays with `cwd`, timeout, separate `stdout`/`stderr` capture, and new POSIX process groups (`start_new_session=True`) so forced abort can terminate entire subprocess trees cleanly. Swapped in tests only for `agy` and `gh`; real `git` runs directly against temporary repositories.

7. **Thin `/harness` Skill & `/aegis-setup` Extension**:
   - `.agents/skills/harness/SKILL.md` translates `/harness watch`, `/harness run [--ticket <id>]`, `/harness status`, and `/harness stop [--force]` into launcher calls (always passing `--detach` for `/harness watch`).
   - `/aegis-setup` scaffolds `.aegis/harness.json`, adds `.aegis/*` + `!.aegis/harness.json` to `.gitignore`, optionally creates the `aegis-harness` PATH symlink, and wires `/harness` into core repo docs so `validate_skills.py` passes with zero errors and zero orphan-skill warnings.

---

### 2. Configuration, Runtime Directory & State Schema

The repository's `.gitignore` **must** contain:

```gitignore
.aegis/*
!.aegis/harness.json
```

This keeps `.aegis/harness.json` (which contains zero secrets) trackable in git across maintainers while ensuring **all** runtime files — including `.aegis/reflect-input/`, `.aegis/ticket-context/`, `.aegis/locks/`, `.aegis/runs/`, `.aegis/worktrees/`, `.aegis/state.json`, `.aegis/state.lock`, `.aegis/git.lock`, `.aegis/watcher.pid`, and `.aegis/watcher.log` — are always ignored and can never leak into a commit.

**Configuration schema (`.aegis/harness.json`)**:

```json
{
  "provider": "github",
  "base_branch": "main",
  "maintainers": ["<github-username>"],
  "local_tickets_dir": ".scratch",
  "labels": {
    "ready": "ready-for-agent",
    "in_progress": "in-progress",
    "human": "ready-for-human"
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

**Startup validation & preflight (fail fast with exit code `1`)**:
- `provider` must be `"github"` or `"local_markdown"`.
- `max_parallel_worktrees >= 1`, `retry_budget >= 0`, `poll_interval_seconds >= 1`, `heartbeat_interval_seconds >= 1`.
- Timeout strings must match `^[1-9][0-9]*(s|m|h)$`.
- `allow_network_in_execute` must be boolean (default `false`).
- Git `user.name` and `user.email` must be configured in the repo/global git config (required for host-owned commits).
- When `provider == "github"`: `maintainers` MUST be a non-empty list of non-empty strings (fail closed), git remote `origin` MUST exist, and `gh auth status` MUST succeed.

**Runtime state schema (`.aegis/state.json`)**:
Protected by exclusive `fcntl.flock` on `.aegis/state.lock` around every read-modify-write, persisted atomically via temp file + `os.replace`:

```json
{
  "schema_version": 1,
  "tickets": {
    "<canonical_ticket_id>": {
      "slug": "<sanitized_slug>",
      "status": "in_progress | ready_for_human_merge | completed | escalated",
      "branch": "aegis/<slug>",
      "head_sha": "<40-char-sha-or-null>",
      "pr_ref": "<pr-number-or-url-or-null>",
      "worktree_path": ".aegis/worktrees/<slug> | null",
      "escalation_reason": "<reason-or-null>",
      "reflect_branch": "aegis/reflect-<slug>-<ts> | null",
      "updated_at": "<ISO-8601-UTC>",
      "completed_at": "<ISO-8601-UTC-or-null>"
    }
  }
}
```
_(Note: aligns with `ADR 0002`'s transient runtime state contract, using underscored status values and separating `ready_for_human_merge` from post-merge `completed` so human merge gates are enforced cleanly.)_

---

### 3. Verified `agy -p` Invocation, Split-Privilege Sandbox & Timeout Contract

From two live headless `agy -p` prototype probes run during design (success smoke check + `--print-timeout 1s` timeout probe), invoking:

```text
agy -p "<prompt>" [--sandbox] --mode auto --print-timeout <duration> --output-format json --json-schema <schema_file>
```

produces a single-line JSON outer envelope on stdout (trimmed to decision-rich fields from the prototypes):

**Success envelope (`exit_code == 0`)**:
```json
{
  "conversation_id": "1ebb5c45-d0bc-4f26-a710-29436fdac7e4",
  "status": "SUCCESS",
  "response": "<raw json string>",
  "duration_seconds": 13.22,
  "num_turns": 1,
  "structured_output": { "...stage schema payload..." },
  "usage": {
    "input_tokens": 17439,
    "output_tokens": 1165,
    "thinking_tokens": 1119,
    "cache_read_tokens": 0,
    "total_tokens": 18604
  }
}
```

**Timeout envelope (`exit_code == 3`)**:
```json
{
  "conversation_id": "95a3dba1-d007-4985-a527-df514467ffe1",
  "status": "ERROR",
  "response": "",
  "error": "print timeout after 1s with the turn still in progress; the response is partial",
  "duration_seconds": 0,
  "num_turns": 0,
  "usage": { "input_tokens": 0, "output_tokens": 0, "thinking_tokens": 0, "cache_read_tokens": 0, "total_tokens": 0 },
  "finished_reason": "print_timeout"
}
```

**Mandatory stage runner invariants**:
1. **Forbidden flags**: NEVER pass `-c`, `--continue`, `-r`, `--conversation`, `--resume`, or `--dangerously-skip-permissions`. Pass prompts via `subprocess` argv arrays (never `shell=True`) using `--prompt=<text>` or unambiguous flag ordering so prompts beginning with `-` are never parsed as flags.
2. **Split-Privilege & linked git worktrees**:
   - In workspace directories, `agy --sandbox` keeps `.git/` read-only (blocking `.git/hooks`, `.git/config`, and cross-branch tampering). Therefore **none of the three stages ever run `git commit` or `git push`**; the Python host exclusively performs all `git add`, `git commit`, `git push`, PR, and tracker mutations outside the sandbox.
   - `Quality` and `Reflect` **always** pass `--sandbox --mode auto`.
   - `Execute` passes `--sandbox --mode auto` by default; only when `allow_network_in_execute` is explicitly `true` does `Execute` omit `--sandbox` while keeping `--mode auto` (and host-owned commits still apply uniformly).
3. **Deterministic timeout classification (`stage_timeout`)**: Classify as `stage_timeout` if ANY of:
   - Parsed stdout JSON envelope has `"finished_reason" == "print_timeout"`, OR
   - Process exit code is `3` with `print_timeout` in stderr or envelope, OR
   - Host safety watchdog (`stage_timeout_seconds + 30s`) hits `subprocess.TimeoutExpired` and terminates the child process group.
4. **Envelope parsing**: Any other non-zero exit code, invalid stdout JSON, `envelope["status"] != "SUCCESS"`, missing/empty `envelope["conversation_id"]`, or schema mismatch in **`envelope["structured_output"]`** classifies as `invalid_stage_output`. Never read stage fields from top-level envelope keys or regex-parse prose.
5. **Telemetry capture**: Persist `conversation_id`, `duration_seconds`, `num_turns`, and `usage` into each stage entry of the **Run Record**.

---

### 4. Stage JSON Schemas & Semantic Verification Rules

All three schemas enforce `"additionalProperties": false` and are validated against `envelope["structured_output"]` (trimmed decision schemas):

#### Execute (`execute_result.schema.json`)
```json
{
  "type": "object",
  "required": ["status", "commit_message", "tests_command", "tests_passed", "summary"],
  "additionalProperties": false,
  "properties": {
    "status": { "type": "string", "enum": ["completed", "blocked"] },
    "commit_message": { "type": ["string", "null"] },
    "tests_command": { "type": ["string", "null"] },
    "tests_passed": { "type": "boolean" },
    "summary": { "type": "string", "minLength": 1 }
  }
}
```
Post-`Execute` host validation & commit steps:
1. **Short-circuit on blocked/failed tests**: If `status == "blocked"` or `tests_passed == false`, immediately enter **Escalation** (`execute_failed`, 0 retries burned) before running diff/commit checks.
2. **Completed semantic checks**: Require `commit_message` and `tests_command` to be non-empty strings. Verify `HEAD == <pre_attempt_head>` (reject unexpected agent commits as `invalid_stage_output`).
3. **Non-empty diff check (including retries `k >= 2` and untracked files)**: Run `git status --porcelain`. If empty (zero tracked edits and zero untracked non-ignored files), reject as `invalid_stage_output` (prevents no-op retries).
4. **Read-only Local Markdown guard**: When `provider == "local_markdown"`, verify zero changed/untracked paths fall inside `local_tickets_dir`. Violation → `invalid_stage_output`.
5. **Host commit**: Python removes any temporary `.aegis/ticket-context/` staging helper if needed (already gitignored), stages all non-ignored worktree changes (`git add -A`), runs `git commit -m <commit_message>`, and records the real `commit_sha`. If `git commit` fails (e.g., failing pre-commit hook), enter **Escalation** (`host_command_failed`).

#### Quality (`quality_verdict.schema.json`)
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
Post-`Quality` host validation & commit steps (Python passes expected `docs/reviews/<YYYY-MM-DD>_<slug>_attempt-<k>_review.md` in prompt):
1. **Zero-context isolation proof**: `quality.conversation_id` MUST NOT equal any `execute.conversation_id` recorded for this Ticket.
2. **No commits created**: Verify `HEAD == <pre_quality_head>`.
3. **Path & symlink containment**: Reject absolute paths, `..` components, or symlinks (`os.path.islink`); require `os.path.realpath(worktree / review_path)` to resolve strictly inside `os.path.realpath(worktree / "docs/reviews")`, and require the file to be non-empty UTF-8 text.
4. **Strict single-file write boundary**: Run `git status --porcelain`. Require **exactly one** changed/untracked path in the entire worktree, matching `review_path`. This simultaneously blocks production code edits, stray extra files in `docs/reviews/`, and stale Attempt-1 report reuse on `k >= 2`.
5. **Verdict/count consistency**: `verdict == "APPROVE"` requires `blocking_count == 0`; `verdict == "REQUEST_CHANGES"` requires `blocking_count >= 1`.
6. Any violation of (1)–(5) → immediate **Escalation** (`invalid_stage_output`).
7. **Host commit**: Python stages and commits `review_path` (`git add -- <review_path> && git commit -m "docs(review): <slug> attempt <k>"`) and pushes on GitHub repos. Failure → `host_command_failed`.

#### Reflect (`reflect_result.schema.json`)
```json
{
  "type": "object",
  "required": ["changes_proposed", "commit_message", "files_changed", "summary"],
  "additionalProperties": false,
  "properties": {
    "changes_proposed": { "type": "boolean" },
    "commit_message": { "type": ["string", "null"] },
    "files_changed": { "type": "array", "items": { "type": "string", "minLength": 1 } },
    "summary": { "type": "string", "minLength": 1 }
  }
}
```
`Reflect` execution & host validation rules:
- Runs in a fresh temporary worktree `.aegis/worktrees/reflect-<slug>/` checked out from `<base_ref>` on uniquely named branch `aegis/reflect-<slug>-<YYYYMMDD-HHMMSS>` (preventing branch collisions across Ticket re-runs).
- Python copies the pre-reflect **Run Record** and the Ticket's `docs/reviews/` reports into gitignored `.aegis/reflect-input/` inside the reflect worktree so sandboxed `Reflect` reads them locally without accessing the main repository.
- Before inspecting the diff, Python deletes `.aegis/reflect-input/` (defense-in-depth alongside `.aegis/*` in `.gitignore`).
- **Non-fatal guarantee**: Any `Reflect` timeout, non-zero exit, invalid JSON, unexpected `HEAD` change, or host commit/push failure records `reflect.status = "warning"` and `reflect.error` in the **Run Record**, cleans up the temporary reflect worktree and branch, and NEVER fails or escalates the Ticket PR.
- If `changes_proposed == true`: Python checks `git status --porcelain` (non-empty) and non-empty `commit_message`. If valid, Python stages (`git add -A`), commits, captures real `commit_sha` and authoritative `files_changed` from `git diff --name-only <base_ref>..HEAD`:
  - On GitHub: pushes `aegis/reflect-<slug>-<ts>`, opens Draft PR (`chore(reflect): learnings from <ticket_id>`), and removes the temporary reflect worktree + local reflect branch.
  - On Local Markdown: removes the temporary reflect worktree while preserving local branch `aegis/reflect-<slug>-<ts>` and records it in `.aegis/state.json` and the **Run Record**.
- If `changes_proposed == false` OR `git status --porcelain` is empty: records `reflect.status = "completed"`, `changes_proposed = false`, `summary = "no changes proposed"`, skips Draft PR creation, and deletes both the temporary reflect worktree and branch.

---

### 5. Backlog Provider Rules & Ready Ticket Gate

#### Canonical Ticket IDs, Slugs & Ordering
- **GitHub Issues**: `ticket_id = "<number>"` (e.g., `"42"`; `--ticket` accepts `"42"` or `"#42"`), `<slug> = "ticket-<number>"`, Ticket branch `aegis/ticket-<number>`, dispatched in ascending numeric issue order.
- **Local Markdown**: `ticket_id = "<feature-slug>/<NN>-<slug>"`, `<slug> = "<feature-slug>--<NN>-<slug>"`, Ticket branch `aegis/<slug>`, dispatched in ascending lexicographical path order.

#### Shared Ready Ticket Preconditions
1. Carries configured `labels.ready` (`ready-for-agent`) and is NOT currently `in_progress`, `ready_for_human_merge`, `completed`, or `escalated`.
2. No live-PID lockfile exists at `.aegis/locks/<slug>.lock`.
3. Declares a **Spec** path (`Spec: <path>` or `**Spec:** <path>`, or sibling `<local_tickets_dir>/<feature-slug>/spec.md` for Local Markdown) whose resolved `realpath` stays strictly inside the repository root (blocks `..` and symlink escapes) and exists (at `<base_ref>` for GitHub; in repo working tree or `<base_ref>` for Local Markdown).
4. All declared `blocked-by` dependencies are satisfied.

#### GitHub Issues Provider Rules
- **Maintainer allowlist**: Queries paginated issue timeline events (`repos/{owner}/{repo}/issues/<n>/timeline`) to find the **most recent `labeled` event** for `labels.ready`, comparing `event.actor.login.lower()` against lowercased `maintainers`. Unauthorized or missing actors are skipped without mutating the issue and logged as skipped-unauthorized.
- **Prompt-injection hygiene**: Only the Ticket title, Ticket body, and linked Spec path are passed to `Execute` — issue comments are excluded from prompts.
- **Dependencies (`blocked-by`)**: Checks **both** GitHub native dependencies (`issue_dependencies_summary.blocked_by == 0` when present) and body lines matching `Blocked by:` / `**Blocked by:**` referencing `#<number>` (every referenced issue must be `CLOSED`; unresolvable references fail closed).
- **Claim**: Adds `labels.in_progress` and updates `.aegis/state.json` to `in_progress`.
- **Draft PR & Approval**: On Attempt 1 after valid `Execute` commit, pushes `aegis/ticket-<n>` and creates a Draft PR (`Closes #<n>`, `Spec: <spec_path>`). On retries, pushes to the same branch. On `Quality` `APPROVE`, removes **both** `labels.in_progress` and `labels.ready`, runs `gh pr ready`, posts concise approval comment, updates `.aegis/state.json` to `ready_for_human_merge`, and deletes the local worktree and local branch `aegis/ticket-<n>` after push (remote branch stays open for the PR).
- **Escalation handoff**: Removes `labels.in_progress` and `labels.ready`, adds `labels.human` (`ready-for-human`), updates `.aegis/state.json` to `escalated`, and posts a concise handoff comment with `escalation_reason`, Draft PR link (if opened), latest `review_path` (if any), preserved worktree path, and Run Record path.

#### Local Markdown Provider Rules
- **Discovery**: Scans `<local_tickets_dir>/<feature-slug>/issues/<NN>-<slug>.md` strictly read-only.
- **Zero remote/GitHub operations**: Local Markdown NEVER invokes `gh` and NEVER runs `git push`. If git remote `origin` exists, it branches from `origin/<base_branch>` (after serialized `git fetch origin <base_branch>`); otherwise it branches from local `<base_branch>`. Verified Ticket branches (`aegis/<slug>`) and non-empty Reflect branches remain locally for human merge.
- **Untracked Spec support**: If the Ticket's referenced Spec file is untracked in git (e.g., gitignored `.scratch/<feature-slug>/spec.md`), Python copies it into gitignored `.aegis/ticket-context/spec.md` inside the Ticket worktree so sandboxed `Execute` and `Quality` can read it without leaving the worktree.
- **Auto-completion reconciliation**: At the start of `list_ready_tickets`, for every `.aegis/state.json` entry with `status == "ready_for_human_merge"` and non-null `head_sha`, Python runs `git merge-base --is-ancestor <head_sha> <base_ref>`. If true (human merged the branch), Python transitions the entry to `status: "completed"` with `completed_at`, automatically unblocking downstream `blocked-by` Tickets.
- **Dependencies (`blocked-by`)**: Omitted or `None` / `None (can start immediately)` = unblocked. Otherwise extracts referenced ticket numbers (`01`, `02`) or slugs within `<feature-slug>`. Any reference to a nonexistent ticket file fails closed (skipped with warning). A blocker is satisfied when its `.aegis/state.json` status is `completed` OR its markdown `Status:` is `done`, `resolved`, or `closed`.

---

### 6. Bounded Auto-Fix State Machine, Escalation, Concurrency & Signals

#### Loop Ordering & Retry Budget (`max_attempts = retry_budget + 1`)
1. Archive any prior `.aegis/runs/<slug>.json` to `.aegis/runs/<slug>.<YYYYMMDD-HHMMSS>.json`.
2. Acquire atomic lock `.aegis/locks/<slug>.lock` (`O_CREAT | O_EXCL`), check for existing branch/worktree (if present → immediate **Escalation** `worktree_conflict`), create worktree, start background heartbeat updater (`heartbeat_interval_seconds`).
3. For Attempt `k = 1..max_attempts`:
   - Update lock (`stage: "execute"`, `attempt: k`). Run `Execute` (on `k >= 2`, pass prior `Quality` `review_path` and summary). Validate + host-commit + push/Draft PR (GitHub).
   - Update lock (`stage: "quality"`, `attempt: k`). Run fresh zero-context `Quality`. Validate + host-commit review report + push (GitHub).
   - If `verdict == "APPROVE"`: execute `mark_ready_for_human`, persist pre-reflect Run Record (`final_status: "ready_for_human_merge"`, `reflect.status: "pending"`), update lock (`stage: "reflect"`), run `Reflect`, persist final Run Record, remove Ticket & reflect worktrees (and local branch on GitHub), release `.aegis/locks/<slug>.lock`, return.
   - If `verdict == "REQUEST_CHANGES"` and `k < max_attempts`: continue to `k + 1`.
   - If `verdict == "REQUEST_CHANGES"` and `k == max_attempts`: enter **Escalation** (`retry_budget_exhausted`).

#### Complete Escalation Trigger Matrix (8 Reasons)

| Trigger | Retries Consumed | `escalation_reason` | Runs `Reflect`? |
| :--- | :--- | :--- | :--- |
| `Quality` `REQUEST_CHANGES` on final attempt | All (`retry_budget`) | `retry_budget_exhausted` | Yes |
| `Execute` returns `status: "blocked"` or `tests_passed: false` | 0 (immediate) | `execute_failed` | Yes |
| `Execute` or `Quality` hits `stage_timeout` | 0 (immediate) | `stage_timeout` | Yes |
| Non-zero exit, malformed/non-`SUCCESS` JSON, schema/diff/symlink/isolation mismatch | 0 (immediate) | `invalid_stage_output` | Yes |
| Host `git` (`commit`/`push`/`worktree`) or `gh` mutation fails mid-Ticket | 0 (immediate) | `host_command_failed` | No |
| Existing branch or worktree already present for a newly claimed Ticket | 0 (immediate) | `worktree_conflict` | No |
| Startup finds `.aegis/locks/<slug>.lock` owned by a dead PID during `execute`/`quality` | 0 (immediate) | `stale_lock_crash` | No |
| User triggers `stop --force` or 2nd `Ctrl-C` during `execute`/`quality` | 0 (immediate) | `aborted_by_user` | No |

#### Deterministic Escalation Sequence
1. Halt all further attempts for the Ticket.
2. Preserve `.aegis/worktrees/<slug>/` and branch `aegis/<slug>` on disk.
3. Persist pre-reflect Run Record (`.aegis/runs/<slug>.json`) with `final_status: "escalated"`, `escalation_reason`, and `preserved_worktree`.
4. Perform best-effort provider Escalation handoff (GitHub label/comment or `.aegis/state.json`); if the provider API call itself fails, record the error in the Run Record and watcher log and continue to lock release.
5. If the trigger matrix runs `Reflect`, update lock (`stage: "reflect"`), run `Reflect`, and persist final Run Record with `reflect` outcome.
6. Remove `.aegis/locks/<slug>.lock`.

#### Concurrency, Locking, IPC Signals & Crash Recovery
- **Inter-process serialization**: All `.aegis/state.json` read-modify-write operations, `.aegis/watcher.pid` updates, and startup stale-lock recovery scans acquire exclusive `fcntl.flock` on `.aegis/state.lock`. All `git fetch` operations acquire `.aegis/git.lock`.
- **PID liveness check**: `os.kill(pid, 0)` returning `None` or raising `PermissionError` = **alive**; `ProcessLookupError` = **dead**.
- **Heartbeat**: Background thread refreshes `heartbeat_at` in `.aegis/locks/<slug>.lock` every `heartbeat_interval_seconds` for display in `aegis-harness status` (crash recovery uses deterministic PID liveness, avoiding false-positive kills on slow stages).
- **`watch` singleton & `run` coexistence**: `watch` checks `.aegis/watcher.pid` under `.aegis/state.lock`; if alive, exits `1` telling the user to run `status` or `stop`. `run [--ticket <id>]` MAY run alongside an active `watch` because per-Ticket `O_CREAT | O_EXCL` locks and `.aegis/state.lock` prevent duplicate claims or duplicate crash-recovery handoffs. Transient `watch` poll errors (`git fetch` / `gh` outage) log a warning and retry on the next `poll_interval_seconds`.
- **Startup crash recovery** (runs under `.aegis/state.lock` at the start of both `watch` and `run`): Scans `.aegis/locks/*.lock`. For any dead-PID lock:
  - If `stage == "reflect"` AND `.aegis/runs/<slug>.json` already has `final_status == "ready_for_human_merge"`: set `reflect.status = "warning"` (`"watcher_crashed_during_reflect"`), delete temporary reflect worktree/branch, and delete the lock — **do not escalate the approved PR**.
  - Otherwise: execute **Escalation** (`stale_lock_crash`), preserving the Ticket worktree and deleting the stale lockfile.
- **Non-racy `stop` / `stop --force` IPC**:
  - `aegis-harness stop`: Under `.aegis/state.lock`, if no live watcher PID exists, remove stale `.aegis/watcher.pid`, print `Watcher is not running`, exit `0`. Otherwise set `drain_requested: true` in `.aegis/watcher.pid`, send `SIGTERM`, print `Draining watcher (PID <pid>)...`, and exit `0` immediately (non-blocking for `/harness stop`).
  - `aegis-harness stop --force`: If no live watcher PID exists, clean stale PID file and exit `0`. Otherwise set `force_abort_requested: true` in `.aegis/watcher.pid`, send `SIGUSR1` to watcher PID, wait up to 10s for exit, and exit `0` (or `1` if still alive).
  - **Watcher signal handlers**: `SIGUSR1` triggers immediate forced abort. `SIGINT`/`SIGTERM` checks `force_abort_requested` first; on 1st signal enters `draining` (stops claiming new Tickets, lets active runs finish cleanly, removes `.aegis/watcher.pid`, exits `0`); on 2nd signal triggers forced abort.
  - **Forced abort behavior**: Sends `SIGTERM` to every active child `agy` process group (escalating to `SIGKILL` after 5s). Tickets in `execute`/`quality` enter **Escalation** (`aborted_by_user`, preserving worktrees, skipping `Reflect`). Tickets already `ready_for_human_merge` running `Reflect` record `reflect.status = "warning"` (`"aborted_by_user"`), clean up the temporary reflect worktree/branch, and keep `final_status: "ready_for_human_merge"`. Removes `.aegis/watcher.pid` and exits cleanly.

---

### 7. Durable Run Record Contract (`.aegis/runs/<slug>.json`)

Every Ticket execution writes an atomically updated JSON **Run Record** containing:
- Identity: `ticket_id`, `slug`, `provider`, `spec`, `branch`, `pr_ref` (PR number/URL or `null`).
- Outcome: `final_status` (`"in_progress"`, `"ready_for_human_merge"`, `"escalated"`), `escalation_reason` (`null` or one of the 8 trigger strings), `preserved_worktree` (path or `null`), `started_at`, `finished_at`, `host_errors[]`.
- `attempts[]`: Ordered list of attempts, each recording `attempt`, `execute` (`status`, `commit_sha`, `commit_message`, `tests_command`, `tests_passed`, `summary`, `conversation_id`, `duration_seconds`, `num_turns`, `usage`, `error`), and `quality` (`verdict`, `blocking_count`, `review_path`, `summary`, `conversation_id`, `duration_seconds`, `num_turns`, `usage`, `error`).
- `reflect`: `status` (`"pending"`, `"completed"`, `"skipped"`, `"warning"`), `changes_proposed`, `commit_sha`, `files_changed`, `draft_pr_ref` (or `reflect_branch`), `summary`, `conversation_id`, `duration_seconds`, `usage`, `error`.

---

## Testing Decisions

### What Makes a Good Test
Tests verify **external behavior across public seams**, never internal helper functions or mock-call sequences. Every test sets up a real repository state, runs a real Harness operation, and asserts observable artifacts: git branches and commits, preserved vs. removed worktrees, lockfiles, `.aegis/state.json`, `.aegis/runs/<slug>.json` **Run Records**, CLI exit codes/stdout, and provider handoff actions.

### Prior Art in This Repository
Existing tests follow Python standard-library `unittest.TestCase` using isolated `tempfile.mkdtemp()` workspaces cleaned up in `tearDown` (matching the pattern in the repository's skill-validation test suite). All Harness tests will run under `python3 -m unittest discover -s tests` with zero external test dependencies.

### Test Seams & Strategy (Confirmed)

1. **Primary Public Seam — Harness CLI / Dispatcher (`run`, `watch`, `stop`, `status`)**:
   - Exercised end-to-end against real temporary `git` repositories:
     - **Online simulation**: A real temp `git` repo paired with a real local bare `git` repo (`git init --bare`) as `origin` so `git fetch`, `git worktree add`, host `git commit`, `git push`, and `origin/<base>...HEAD` diffs run **for real** without network access.
     - **Offline simulation**: A real temp `git` repo with no `origin` remote verifying Local Markdown branch creation, untracked Spec staging, `git merge-base --is-ancestor` auto-completion, and zero `gh`/`git push` calls.
   - Real `git worktree`, real `.aegis/locks/` (including dead-PID crash recovery), real `fcntl.flock` concurrency on `.aegis/state.json`, real `.aegis/runs/` **Run Records**, real Local Markdown parsing, and real stdlib JSON-schema validation all execute unmocked.

2. **Single Injected External Seam — External CLI Command Runner (`agy` and `gh`)**:
   - **Stub `agy` adapter**: Returns the prototype-verified `agy -p` JSON envelopes (both success and `exit_code == 3` / `finished_reason == "print_timeout"` timeout envelopes) and performs real worktree filesystem edits (without touching `.git`), simulating happy runs, no-op retries, `Reflect` edits, timeouts, non-zero exits, malformed JSON, contradictory verdicts, symlink escapes, edits outside `docs/reviews/`, and duplicate `conversation_id`.
   - **Stateful stub `gh` adapter**: Simulates GitHub issue listing, paginated timeline events (case-insensitive maintainer allowlist), native `issue_dependencies_summary.blocked_by` + body `Blocked by` resolution, label edits (verifying both `in-progress` and `ready-for-agent` removal on `APPROVE`), comments, and Draft/Ready PR transitions.
   - **Local Markdown provider**: Tested 100% with the real production adapter (no stub).

3. **Existing Repository Seam — Skill & Documentation Validator**:
   - Existing `validate_skills.py` checks (`validate_repository`, `validate_skill_file`) verify the new `/harness` skill frontmatter, updated `/aegis-setup` skill, relative links, internal anchors, and zero orphan-skill warnings.

### Core Behavioral Scenarios Covered
- Happy path: `Execute` → host commit → `Quality` `APPROVE` → host commits review report → GitHub removes `ready-for-agent` + `in-progress` and marks PR ready (no re-claim loop on next poll) → `Reflect` opens Draft PR (and no-op `Reflect` skips Draft PR) → worktrees & locks cleaned up, exit code `0`.
- Bounded remediation: `Quality` `REQUEST_CHANGES` on Attempt 1 → `Execute` Attempt 2 fixes issue using `review_path` → `Quality` `APPROVE` → succeeds within `Retry Budget`.
- Retry exhaustion: 3 consecutive `REQUEST_CHANGES` → `Escalation` (`retry_budget_exhausted`, exit code `2`), worktree preserved, `Reflect` runs while lock held, lock removed, human handoff executed.
- Immediate Escalation without consuming retries: `stage_timeout` (verified `finished_reason: "print_timeout"` & watchdog), `invalid_stage_output` (malformed JSON, no-op retry on `k >= 2`, contradictory `APPROVE`/`blocking_count`, stale Attempt-1 `review_path`, symlink escape, extra file in `docs/reviews/`, `Quality` committing or editing code, duplicate `conversation_id`, `bool` masquerading as `integer`), `execute_failed` (`status: "blocked"` with `commit_message: null` or `tests_passed: false`), `host_command_failed` (`git push` / `gh` failure), and `worktree_conflict`.
- Non-fatal `Reflect` failure & crash recovery: `Reflect` timeout, invalid JSON, `stop --force` during post-`APPROVE` `Reflect`, and dead-PID crash during post-`APPROVE` `Reflect` all log warnings without escalating `ready_for_human_merge`.
- GitHub security & readiness gates: case-insensitive `maintainers` allowlist, fail-closed on empty `maintainers` or failed `gh auth status`, native + body `blocked-by`, missing/path-traversing `Spec:`, comments excluded from prompts.
- Local Markdown isolation & auto-completion: `.scratch/` ticket files remain byte-for-byte untouched across parallel `N = 2` worktrees, concurrent `.aegis/state.json` writes suffer zero lost updates under `fcntl.flock`, untracked Spec is readable inside worktree, and merging upstream branch into `<base>` automatically transitions `ready_for_human_merge` → `completed` and unblocks downstream Ticket.
- Lifecycle, IPC & crash recovery: single-watcher PID guard, graceful `stop` drain returns immediately and finishes in-flight Ticket without claiming queued Tickets, `stop --force` via `SIGUSR1` kills child process group and escalates `aborted_by_user` while preserving worktree, transient poll outage retries cleanly, and startup dead-PID recovery escalates `stale_lock_crash` exactly once under `.aegis/state.lock`.

---

## Out of Scope

- **Auto-merging pull requests**: Both Ticket PRs and `Reflect` Draft PRs strictly require human review and merge.
- **GitHub Actions / cloud CI runner runtime**: Version 1 runs exclusively as a local host dispatcher (`ADR 0001`).
- **Additional backlog providers beyond v1**: GitLab, Linear, and Jira providers are deferred until after the GitHub Issues and Local Markdown adapters are proven.
- **Non-Antigravity agent backends**: Abstracting across Claude Code, Codex, or other agent CLIs is out of scope; v1 invokes `agy -p` natively.
- **Windows native process-group / `fcntl` support**: Version 1 targets POSIX (Linux/macOS); Windows support is deferred.
- **Interactive web dashboard or GUI**: Observability is delivered via `aegis-harness status`, `.aegis/watcher.log`, `.aegis/runs/`, and PR/Ticket summaries.
- **Automatic resolution of cross-PR `AGENTS.md` merge conflicts**: Concurrent `Reflect` Draft PRs are resolved by humans during PR review (`ADR 0003`).
- **Automatic re-execution of escalated Tickets**: Re-queuing an escalated Ticket always requires explicit human intervention (cleaning/merging preserved worktree and re-enabling readiness).

---

## Further Notes

- **Interactive vs. Automated Parity**: The Harness intentionally wraps existing AEGIS skills (`/tdd`, `/codebase-design`, `/code-review`, `/security-audit`, `/retro`) inside deterministic prompts and JSON schemas rather than duplicating engineering guidelines inside Python code, keeping manual and automated runs aligned with the same repository standards.
- **Doc Sync Note**: Because Goldfish auditing caught that `agy --sandbox` mounts `.git/` read-only inside workspace directories, this Spec assigns `git commit` exclusively to the Python host. Update [docs/HARNESS.md](../HARNESS.md)'s low-level walkthrough (`commit_message` instead of `commit_sha` returned by `Execute`/`Reflect`) to match this Spec during implementation or doc sync.
- **Setup Prerequisite for Publishing**: Before publishing this Spec or decomposed Tickets to this repository's issue tracker, run `/aegis-setup` so `docs/agents/issue-tracker.md` and `docs/agents/triage-labels.md` define the tracker target for AEGIS itself.
- **Recommended Vertical Slice Decomposition (Preview for `/to-tickets`)**:
  1. Core Harness runner (`./scripts/aegis-harness run --ticket`), config loader + preflight, workspace/lock/state manager (host-owned commits, `fcntl.flock`), stdlib schema validator, and Local Markdown provider (offline & online, auto-completion) with `Execute → Quality → Retry Budget → Escalation`.
  2. GitHub Issues backlog provider (`gh` adapter, case-insensitive maintainer allowlist timeline check, native + body `blocked-by`, Draft → Ready PR lifecycle with label cleanup, and Escalation handoff).
  3. Continuous `watch [--detach]`, non-racy `stop [--force]`, `status`, parallel worktree dispatch (`N`), heartbeat locks, and dead-PID crash recovery (`stale_lock_crash` + post-`APPROVE` `Reflect` recovery).
  4. Automated `Reflect` stage (sandboxed `.aegis/reflect-input/`, host commit, no-op suppression, non-fatal warnings, Draft PR / local reflect branch) + `/harness` skill + `/aegis-setup` kit scaffolding and doc wiring.
