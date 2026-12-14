# Code Review Report: feat/automation-harness (Spec #5, Tickets #6–#10)

- **Date**: 2026-12-14
- **Base Ref**: `main` (`cdee432`)
- **Initial Review HEAD**: `feat/automation-harness` (`0be2a21`)
- **Re-Verification HEAD**: `feat/automation-harness` (`17a118d`)
- **Spec Source**: GitHub Issue `#5` (Tickets `#6`–`#10`), `docs/adr/0001-local-dispatcher-harness.md`, `docs/adr/0002-per-repo-backlog-provider.md`, `docs/adr/0003-bounded-autofix-and-per-cycle-reflect.md`
- **Status**: `APPROVED` (`APPROVE` — re-verified on `17a118d`)

## Executive Summary

- **Final Gate Verdict**: **`APPROVE`** (upgraded from `REQUEST_CHANGES` after re-verifying commit `17a118d`)
- **Open Findings (Post-Fix `17a118d`)**: **1** (`0 [BLOCKER]`, `0 [MAJOR]`, `1 [NIT]`)
  - **Standards & Security Axis**: `0 [BLOCKER]`, `0 [MAJOR]`, `1 [NIT]` (remaining helper duplication in Finding #7)
  - **Spec & Drift Audit Axis**: `0 [BLOCKER]`, `0 [MAJOR]`, `0 [NIT]`
- **Initial Pass Findings (`0be2a21`)**: **11** (`1 [BLOCKER]`, `5 [MAJOR]`, `5 [NIT]`) — all `1 [BLOCKER]`, all `5 [MAJOR]`, and `4 [NIT]` (plus 1 of 4 sub-items in Finding #7) are cleanly resolved in `17a118d` with `+9` targeted regression tests (`101` total tests passing).

---

## Re-Verification Pass (`0be2a21..17a118d`)

Verified every finding from the initial review against `git show 17a118d` and `main...HEAD`, checking for regressions in concurrency, signal safety, error handling, privilege boundaries, and Spec #5 adherence. Zero new defects were introduced.

| # | Severity | Axis | Finding | Status in `17a118d` | Verification Evidence |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `[BLOCKER]` | Standards & Security / Spec #5 | Unsynchronized `archive_run_record` before lock acquisition | **RESOLVED** | [orchestrator.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/orchestrator.py#L354-L373) acquires `O_CREAT \| O_EXCL` per-Ticket lock first and calls `archive_run_record` inside the lock-protected `try:` block. Covered by `test_lock_collision_does_not_archive_active_run_record`. |
| 2 | `[MAJOR]` | Standards & Security (Concurrency) | Non-reentrant `threading.Event.set()` in POSIX signal handlers | **RESOLVED** | [lifecycle.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L645-L724) replaces `wake_ev` with a non-blocking `os.pipe()` self-pipe (`_signal_wakeup` / `select.select`), closes both FDs in `finally:` ([L953-L957](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L953-L957)), and restricts `_handle_sigusr1`/`_handle_term` to flag/counter updates + `os.write`. Covered by `test_watch_signal_handlers_are_async_signal_safe_and_close_self_pipe` (AST + live `SIGTERM` + FD leak check). |
| 3 | `[MAJOR]` | Standards (Error Boundaries) | Uncaught `OSError` / `FileNotFoundError` for missing `agy`, `gh`, `git` | **RESOLVED** | Caught in [runner.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/runner.py#L53-L70) (`rc=127`), [config.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/config.py#L201-L212) (`ConfigError`), and [workspace.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/workspace.py#L386-L406) (`HostCommandError` / `rc=127`). Audited all `subprocess.*` calls across `scripts/aegis_harness/` (`0` unguarded calls). Covered by `test_missing_git_and_gh_binaries_fail_preflight_cleanly_with_exit_1` and `test_missing_agy_binary_escalates_cleanly_and_releases_lock`. |
| 4 | `[MAJOR]` | Security / Spec #5 US-32 | `Reflect` did not block edits inside `.aegis/` | **RESOLVED** | [reflect.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/reflect.py#L411-L427) inspects every porcelain entry (including rename source & destination paths) before no-op check/commit, returning a non-fatal warning and cleaning up temporary reflect worktree & branch in `finally:`. Covered by `test_reflect_rejects_edits_to_tracked_aegis_harness_json`. |
| 5 | `[NIT]` | Security (Defense-in-Depth) | `git ls-tree` pathspec magic in GitHub `Spec:` validation | **RESOLVED** | [github.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/providers/github.py#L212-L265) blocks `.git` components, runs `git ls-tree -z`, asserts `len(entries) == 1`, and enforces exact `tree_path == norm_rel` plus regular-file blob mode. Covered in `tests/test_harness_github.py`. |
| 6 | `[NIT]` | Security (Defense-in-Depth) | Local Markdown `Spec:` validation allowed `.git/` & tree objects | **RESOLVED** | [local_markdown.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/providers/local_markdown.py#L308-L346) rejects `.git` and `.`, walks symlink components, and [workspace.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/workspace.py#L554-L556) uses `git cat-file -t` == `"blob"`. Covered in `tests/test_harness_core.py`. |
| 7 | `[NIT]` | Standards (Maintainability) | Fowler smells: Middle Man & duplicated helpers | **PARTIALLY RESOLVED (OPEN `[NIT]`)** | Middle Man `_cleanup_temporary_reflect_artifacts` removed from `lifecycle.py`. Remaining 3 non-blocking helper duplications (`_resolve_repo_path`, provider markdown parsing helpers, path containment checks) deferred as non-blocking `[NIT]`. |
| 8 | `[NIT]` | Standards (Resource Cleanup) | Pipe FD cleanup on double `TimeoutExpired` | **RESOLVED** | [runner.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/runner.py#L85-L100) calls `proc.kill()`, closes `proc.stdout`/`proc.stderr`, and bounded-waits `proc.wait(timeout=0.5)`. |
| 9 | `[MAJOR]` | Spec #5 Section 6 & Ticket #8 AC #5 | Forced abort escalated to `SIGKILL` after 0.5s instead of 5s | **RESOLVED** | Removed main-loop `grace_seconds=0.5` call in [lifecycle.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L888-L898); `_abort_monitor_loop` consistently passes `grace_seconds=5.0` ([L718-L723](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L718-L723)). [runner.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/runner.py#L136-L198) tracks per-`pgid` `_first_sigterm_at` and `_sigkill_not_before` idempotently. Covered by `test_terminate_all_active_tracks_per_pgid_grace_idempotently` and `test_real_subprocess_watch_stop_force_honors_grace_period_beyond_half_second`. |
| 10 | `[MAJOR]` | Spec #5 Section 4 & Ticket #9 AC #2 | Substring slug match in `Reflect` staged unrelated reviews | **RESOLVED** | [reflect.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/reflect.py#L233-L243) uses delimiter-bounded regex `rf"(?:^\|_){re.escape(ticket.slug)}(?:_\|\.\|$)"`. Covered by `test_reflect_slug_matching_does_not_stage_unrelated_prefix_reviews`. |
| 11 | `[NIT]` | Spec #5 Section 6 Edge Case | Post-escalation `Reflect` crash overwrote `escalation_reason` | **RESOLVED** | [lifecycle.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L154-L196) preserves `final_status="escalated"` and original `escalation_reason`, records `reflect.status="warning"` (`watcher_crashed_during_reflect`), cleans up reflect artifacts/lock, and avoids duplicate `provider.escalate_ticket`. Covered by `test_dead_pid_reflect_lock_for_already_escalated_ticket_preserves_reason_without_re_escalating`. |

### Re-Verification Checks Performed (`17a118d`)

| Check | Command | Result |
| :--- | :--- | :--- |
| Full unit & integration test suite | `python3 -m unittest discover -s tests -v` | PASS (`101` tests in `25.04s`, `OK`) |
| Strict skill & doc validation | `python3 scripts/validate_skills.py --strict` | PASS (`27` skills, `6` agents, `0` errors, `0` warnings) |
| Stdlib-only AST import verification | Python AST scan of `scripts/aegis_harness/**/*.py` | PASS (`0` non-stdlib imports) |
| Unsafe sink grep (`shell=True`, `eval`, etc.) | `grep -rnE ... scripts/aegis-harness scripts/aegis_harness/` | PASS (`0` unsafe sinks) |

---

## Initial Review Archive (`0be2a21`)

### Axis 1: Standards & Security Review

#### `[BLOCKER]`

##### 1. Unsynchronized `archive_run_record` Before Per-Ticket Lock Acquisition (Race / Data Corruption) — **RESOLVED in `17a118d`**
- **Axis**: Standards & Security (Concurrency) / Spec #5 Section 6 & Ticket #8 AC #1
- **Location**: [orchestrator.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/orchestrator.py#L354-L373)
- **Original Problem**: `archive_run_record(ticket.slug)` executed before `acquire_ticket_lock(lock_info)`, allowing a colliding `run` invocation to move an active watcher's live Run Record out from under it.
- **Resolution**: Moved `archive_run_record(ticket.slug)` immediately after `acquire_ticket_lock(lock_info)` succeeds inside the lock-protected `try:` block.

---

#### `[MAJOR]`

##### 2. Non-Reentrant `threading.Event.set()` Called Inside POSIX Signal Handlers (Deadlock Risk) — **RESOLVED in `17a118d`**
- **Axis**: Standards & Security (Concurrency / Signal Safety)
- **Location**: [lifecycle.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L645-L724)
- **Original Problem**: Calling `threading.Event.set()` inside `_handle_sigusr1`/`_handle_term` risked self-deadlock on the main thread's non-reentrant `Event._cond` lock.
- **Resolution**: Replaced `wake_ev` with a non-blocking `os.pipe()` self-pipe and `select.select`; signal handlers now only update simple flag/counter variables and write 1 byte to `wake_w_fd`.

##### 3. Uncaught `OSError` / `FileNotFoundError` When `agy`, `gh`, or `git` Binaries Are Missing — **RESOLVED in `17a118d`**
- **Axis**: Standards (Error Boundaries) / Spec #5 Sections 1 & 6
- **Location**: [runner.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/runner.py#L53-L70), [config.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/config.py#L201-L212), [workspace.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/workspace.py#L386-L406)
- **Original Problem**: Missing `agy`, `gh`, or `git` binaries raised uncaught `FileNotFoundError`, crashing preflight or escaping orchestrator escalation.
- **Resolution**: Caught `OSError` in all three subprocess seams (`returncode=127` / `ConfigError` / `HostCommandError`).

##### 4. `Reflect` Does Not Block Edits Inside `.aegis/` (Trust Boundary / Tracked `.aegis/harness.json`) — **RESOLVED in `17a118d`**
- **Axis**: Security (Split-Privilege Trust Boundary) & Spec #5 User Story 32
- **Location**: [reflect.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/reflect.py#L411-L427)
- **Original Problem**: `ReflectRunner.run()` did not reject modifications under `.aegis/` (such as tracked `.aegis/harness.json`).
- **Resolution**: Added explicit `.aegis` / `.aegis/` path guard over `get_status_porcelain(reflect_wt)` prior to commit/PR publication, returning a non-fatal warning and cleaning up temporary reflect artifacts.

---

#### `[NIT]`

##### 5. `git ls-tree` Pathspec Magic Not Neutralized in GitHub `Spec:` Validation — **RESOLVED in `17a118d`**
- **Location**: [github.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/providers/github.py#L212-L265)

##### 6. Local Markdown `Spec:` Validation Does Not Block `.git/` Paths or Non-Blob `tree` Objects — **RESOLVED in `17a118d`**
- **Location**: [local_markdown.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/providers/local_markdown.py#L308-L346), [workspace.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/workspace.py#L554-L556)

##### 7. Fowler Smells: Duplicated Code & Middle Man Across Modules — **PARTIALLY RESOLVED (OPEN NON-BLOCKING `[NIT]`)**
- **Axis**: Standards (Maintainability)
- **Resolved**: Middle Man `_cleanup_temporary_reflect_artifacts` removed from [lifecycle.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py).
- **Remaining (non-blocking `[NIT]`)**:
  - `_resolve_repo_path` duplicated in [reflect.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/reflect.py#L27-L31) and [lifecycle.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L49-L53).
  - `_clean_spec_value`, `_MD_LINK_RE`, and `_NONE_BLOCKER_RE` duplicated in [local_markdown.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/providers/local_markdown.py#L46-L47) and [github.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/providers/github.py#L44).
  - Symlink + `realpath` + `commonpath` containment logic repeated across `orchestrator.py`, `reflect.py`, `providers/github.py`, and `providers/local_markdown.py`.
- **Recommended Follow-Up**: Consolidate shared path/markdown helpers into `workspace.py` and `providers/__init__.py` in a follow-up cleanup PR if desired.

##### 8. Pipe FD Cleanup on Double `TimeoutExpired` in `SubprocessCommandRunner.run` — **RESOLVED in `17a118d`**
- **Location**: [runner.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/runner.py#L85-L100)

---

### Axis 2: Spec #5 & Ticket #6–#10 Review (Goldfish & AST Drift Audit)

#### `[MAJOR]`

##### 9. Forced Abort Escalates to `SIGKILL` After 0.5s Instead of Specified 5s — **RESOLVED in `17a118d`**
- **Axis**: Spec #5 Section 6 & Ticket #8 AC #5
- **Location**: [lifecycle.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L718-L723) and [runner.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/runner.py#L136-L198)
- **Resolution**: Removed the main-loop `grace_seconds=0.5` call and added per-`pgid` `first_sigterm_at` / `sigkill_not_before` tracking in `SubprocessCommandRunner.terminate_all_active`, preserving the full 5s grace window.

##### 10. Substring Slug Match in `Reflect` Stages Unrelated Tickets' Review Reports — **RESOLVED in `17a118d`**
- **Axis**: Spec #5 Section 4 & Ticket #9 AC #2
- **Location**: [reflect.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/reflect.py#L233-L243)
- **Resolution**: Replaced `ticket.slug in entry.name` with delimiter-bounded regex `rf"(?:^|_){re.escape(ticket.slug)}(?:_|\.|$)"`.

---

#### `[NIT]`

##### 11. Crash During Post-Escalation `Reflect` Overwrites Original `escalation_reason` — **RESOLVED in `17a118d`**
- **Location**: [lifecycle.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L154-L196)

---

## Verified Invariants (Passing Areas)

- **Zero third-party dependencies**: AST import audit across `scripts/aegis_harness/` confirmed 100% Python 3.10+ stdlib imports.
- **Command injection & forbidden flags**: Zero `shell=True` usages; all `agy`, `git`, and `gh` invocations use argv lists; `--prompt=<text>`, `--title=<text>`, and `--body=<text>` prevent flag injection; `assert_no_forbidden_flags` blocks `-c`, `--continue`, `-r`, `--conversation`, `--resume`, and `--dangerously-skip-permissions`.
- **Sandbox enforcement**: `StageRunner.run_stage` raises `ValueError` if `quality` or `reflect` is called with `sandboxed=False`; `Execute` defaults to `--sandbox --mode auto` unless `allow_network_in_execute: true`.
- **GitHub security gates**: Fail-closed on empty `maintainers`, missing `origin`, or failed `gh auth status`; paginated timeline check with case-insensitive `actor.login.lower()` verification; unauthorized issues skipped without mutation; issue comments never fetched or included in prompts; dual label removal (`in-progress` + `ready-for-agent`) on `APPROVE`.
- **Local Markdown isolation**: Read-only `.scratch/` discovery, zero `gh` or `git push` calls, `git merge-base --is-ancestor` auto-completion, `fcntl.flock` serialization on `.aegis/state.lock` and `.aegis/git.lock`, and untracked Spec staging/cleanup in `.aegis/ticket-context/spec.md`.
- **Quality invariants**: Distinct `conversation_id` across all prior `Execute` attempts, `HEAD` unchanged, symlink/realpath containment under `docs/reviews/`, single-file `git status --porcelain=v1 -uall -z` write boundary, and `APPROVE` ↔ `blocking_count == 0` / `REQUEST_CHANGES` ↔ `blocking_count >= 1`.
- **Skills, `.gitignore`, and docs (Ticket #10)**: `.agents/skills/harness/SKILL.md`, `.agents/skills/aegis-setup/SKILL.md`, `.agents/skills/aegis-setup/harness.json`, `.gitignore` (`.aegis/*` + `!.aegis/harness.json`), `docs/HARNESS.md`, `docs/WORKFLOW.md`, `README.md`, `AGENTS.md`, and `.agents/skills/aegis-router/SKILL.md` align with Spec #5 and pass strict skill/link validation.

## Limitations

- Live end-to-end execution against real remote GitHub API (`gh`) and live LLM turns (`agy -p`) was not executed in this read-only review; those seams were verified by code inspection, `agy --help` flag verification, and the stubbed `CommandRunner` + real-subprocess integration suite (`101` tests).

---

## Actionable Remediation Checklist

- [x] **[BLOCKER]** [orchestrator.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/orchestrator.py#L354-L373): Move `archive_run_record(ticket.slug)` after `acquire_ticket_lock(lock_info)` so colliding `run`/`watch` processes cannot move an active Ticket's live Run Record.
- [x] **[MAJOR]** [lifecycle.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L645-L724): Remove `threading.Event.set()` calls from `_handle_sigusr1` and `_handle_term` to eliminate main-thread self-deadlock on non-reentrant `Event._cond` locks.
- [x] **[MAJOR]** [lifecycle.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/lifecycle.py#L718-L723) & [runner.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/runner.py#L136-L198): Track per-`pgid` `SIGTERM` timestamps in `SubprocessCommandRunner` and preserve the full `5.0s` grace window before `SIGKILL` during forced abort.
- [x] **[MAJOR]** [reflect.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/reflect.py#L411-L427): Reject any `Reflect` file changes inside `.aegis/` (including tracked `.aegis/harness.json`) as a non-fatal warning before staging/committing.
- [x] **[MAJOR]** [runner.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/runner.py#L53-L70), [config.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/config.py#L201-L212), [workspace.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/workspace.py#L386-L406): Catch `OSError`/`FileNotFoundError` for missing `agy`/`gh`/`git` binaries so preflight exits `1` cleanly and stage failures escalate deterministically.
- [x] **[MAJOR]** [reflect.py](file:///media/saifallah/DATA/desktop_backup/Tech/Projects/AEGIS/scripts/aegis_harness/reflect.py#L233-L243): Replace substring `ticket.slug in entry.name` with delimiter-bounded regex matching so `ticket-1` does not ingest `ticket-10+` review reports.
