# 0005: Fail-Closed Remote Command Approvals and Terminal Session Isolation

## Status
accepted

## Context
Headless `agy -p` turns launched by the **Telegram Bridge** have no interactive terminal UI to render permission prompts. Running with unrestricted `--dangerously-skip-permissions` while gating only `run_command` leaves out-of-workspace file writes (including Antigravity's `hooks.json`, AEGIS scripts, and shell/SSH dotfiles) and destructive MCP tools unguarded. Furthermore, Antigravity user `PreToolUse` hooks **fail open** on process timeout or non-zero exit codes, and installing unnecessary global hooks degrades every normal terminal session.

## Decision
Remote execution under **AEGIS** enforces a fail-closed, least-privilege **Approval Gate** with zero behavioral impact on normal terminal sessions:

- **Least-Privilege Headless Mode (`--mode accept-edits`)**: The bridge spawns `agy -p` with `--mode accept-edits` (verified in a Phase-0 live CLI smoke check) instead of `--dangerously-skip-permissions`, keeping file reads and in-workspace edits automatic while avoiding blanket bypass of non-edit tools.
- **Bridge-Scoped `PreToolUse` Hook (`AGY_TELEGRAM_BRIDGE=1`)**: One global `PreToolUse` hook (150-second outer timeout) checks `AGY_TELEGRAM_BRIDGE=1` immediately. When absent (all normal terminal sessions), it exits `0` returning `{}` with no socket or network calls.
- **Workspace Write Guard**: Under `AGY_TELEGRAM_BRIDGE=1`, `write_file` and `edit_file` are auto-allowed only when the resolved target path is inside the attached workspace `cwd`, and hard-denied outside `cwd`.
- **Fail-Closed Telegram Confirmation**: `run_command` (and non-read-only external/MCP tools by default) sends the full command (preceded by chunk messages if >3,500 chars, plus an `[UNSANDBOXED]` badge when `BypassSandbox` is true) to the sole authorized private chat (`chat.type == "private"` and `from.id == chat.id == allowed_user_id`) with Approve/Deny inline buttons (`16`-char hex `request_id`).
  - Internal approval timeout (`approval_timeout_seconds`, default `120`) is strictly clamped to `[5, 135]` seconds—always below the 150-second outer hook timeout—and tracked via `time.monotonic()`.
  - The entire bridge-active hook runs inside a top-level `try/except BaseException` wrapper so any timeout, IPC disconnect, cancellation, or internal exception exits `0` with valid protojson `{"decision": "deny", "reason": "..."}`.
  - Resolved or timed-out Telegram prompts are edited in place with the outcome (`Approved`, `Denied`, `Cancelled`, `Timed out (Denied)`) and their inline keyboards cleared.
- **Prompt Wrapper Instead of Global `PreInvocation` Hook**: Telegram conciseness and plain-text-question instructions (avoiding TUI-only `ask_question`) are prepended directly by the bridge daemon to the prompt passed to `agy -p`, eliminating a second global hook on every normal terminal turn.

## Considered Options
- **`--dangerously-skip-permissions` + `run_command`-Only `PreToolUse`**: Simple, but allows prompt injection or agent mistakes to overwrite `~/.gemini/config/hooks.json` or `~/.ssh/authorized_keys` via file-write tools without triggering `run_command`.
- **Sandboxed Auto-Mode Only (`--sandbox`, No Remote Approvals)**: Safe and simple, but prevents the user from approving legitimate network/host commands (e.g., `git push`, package installs) while away from their laptop.
- **Global `PreInvocation` Hook for Telegram Context**: Works, but spawns a Python interpreter on every normal terminal turn solely to check `AGY_TELEGRAM_BRIDGE=1` and return `{}`.
- **Least-Privilege `--mode accept-edits` + Bridge-Scoped Fail-Closed `PreToolUse` + Prompt Wrapper (Chosen)**: Protects out-of-workspace files, ensures missed or broken approvals always fail closed, supports remote command confirmation from Telegram, and avoids extra global hooks.

## Consequences
- Phase 0 of implementation must smoke-test the installed `agy` binary to verify `PreToolUse` `"deny"` enforcement under `--mode accept-edits` and confirm UDS access from inside a `PreToolUse` hook.
- Users must keep `approval_timeout_seconds` within `[5, 135]` seconds (clamped automatically at startup and hook runtime).
- Approvals interrupted by laptop sleep/wake fail closed on wake rather than executing unattended.
