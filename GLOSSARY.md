# AEGIS

Autonomous Engineering Guidance & Intelligence System — a disciplined, spec-first workflow and local automation system for AI-assisted software delivery.

## Language

### Telegram Bridge

**Telegram Bridge (AEGIS)**:
The detached local Python 3 standard-library daemon that connects an attached Antigravity CLI conversation to a single private Telegram bot chat over outbound HTTPS long-polling.
_Avoid_: Webhook server, cloud proxy, remote TUI mirror

**Turn-Boundary Handoff**:
Transferring control of an existing Antigravity CLI conversation ID and workspace directory from a terminal session to the Telegram Bridge for subsequent turns (and back via `tg-return` or `agy -r`), without attaching mid-turn to an already-running terminal execution.
_Avoid_: Live terminal sync, screen mirroring

**Approval Gate**:
The bridge-scoped Antigravity `PreToolUse` hook (active only when `AGY_TELEGRAM_BRIDGE=1`) that auto-allows in-workspace edits, hard-denies out-of-workspace writes, and routes shell commands to Telegram inline Approve/Deny buttons over a `0600` Unix domain socket, failing closed on timeout or error.
_Avoid_: Permission bypass, remote sudo

**Bridge State**:
The atomically persisted `state.json` record tracking whether the Telegram Bridge is `active` or `inactive`, its daemon PID, active Unix socket path, attached `conversation_id`, and workspace `cwd` so `/bot-wakeup`, `/bot-sleep`, and `tg-return` coordinate safely across terminals.
_Avoid_: Session cache, lock dump
