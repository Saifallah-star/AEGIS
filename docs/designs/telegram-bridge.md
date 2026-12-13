# AEGIS: Two-Way Telegram Bridge for Antigravity CLI

## Problem Statement

When working with Antigravity CLI (`agy`) on a local workstation, the user must stay at their terminal to continue a conversation. If they step away from their desk between turns during an ongoing investigation or multi-step task, they cannot send follow-up prompts, share screenshots or files from their phone, check run status, or approve shell commands that require confirmation. Leaving the session unattended either stalls follow-up work until they return or requires unreviewed auto-approval. When they return to their laptop, they want to stop remote access and reopen the same conversation in their terminal without losing context or altering their standard terminal workflow.

## Solution

Build **AEGIS**, a locally hosted two-way Telegram bridge for Antigravity CLI controlled by two global slash commands (`/bot-wakeup` and `/bot-sleep`), Telegram bot commands (`/status`, `/cancel`, `/sleep`), and a terminal resume shortcut (`tg-return`).

When the user invokes `/bot-wakeup` inside an Antigravity CLI session, a detached background bridge daemon attaches to that session's conversation ID and working directory for subsequent turn-boundary handoff. The user can close their terminal and continue the same conversation from a single private Telegram bot chat (**AEGIS**)—sending text, photos, or files, checking status, queueing follow-up messages, cancelling active turns, and approving or denying shell commands via inline Telegram buttons before execution. When returning to their laptop, the user stops the bridge via `/sleep` in Telegram, `/bot-sleep` in Antigravity CLI, or `tg-return` in any shell (which stops the bridge and reopens the updated conversation in Antigravity CLI). While AEGIS is inactive, normal Antigravity CLI sessions make no network calls, show no Telegram prompts, and retain standard tool-approval behavior.

## User Stories

1. As an Antigravity CLI user, I want to invoke `/bot-wakeup` in my active terminal session, so that I can hand off my current conversation and working directory to AEGIS on Telegram.
2. As an Antigravity CLI user, I want AEGIS to run as a detached background process after `/bot-wakeup`, so that I can close my terminal window and keep chatting from my phone while my workstation stays awake.
3. As an Antigravity CLI user, I want AEGIS to preserve all prior conversation history from before I invoked `/bot-wakeup`, so that I can continue my task on Telegram without re-explaining context.
4. As an Antigravity CLI user, I want all sessions to communicate through a single private Telegram bot chat named AEGIS, so that each session does not require a new bot or chat thread.
5. As an Antigravity CLI user, I want AEGIS to send a connection notice on Telegram displaying the attached workspace folder when `/bot-wakeup` succeeds, so that I can confirm the bridge is active and pointed at the intended project.
6. As an Antigravity CLI user, I want `/bot-wakeup` to automatically hand off from an older active bridge session to the current session and notify me on Telegram of the switch, so that forgetting to stop an earlier session does not block wakeup.
7. As an Antigravity CLI user, I want to invoke `/bot-sleep` from Antigravity CLI, so that I can stop the background bridge, disconnect Telegram, and receive the `agy --resume` command for that session.
8. As an Antigravity CLI user, I want to send `/sleep` directly from Telegram, so that I can turn off the bridge from my phone while walking back to my desk and receive confirmation that AEGIS is inactive.
9. As an Antigravity CLI user, I want to run a terminal shortcut command (`tg-return`) from any shell, so that the active bridge stops automatically and Antigravity CLI reopens the attached conversation in its original working directory without manual ID copying.
10. As an Antigravity CLI user, I want normal terminal sessions to incur no network calls, Telegram prompts, or tool-approval changes when the bridge is inactive, so that stopping AEGIS restores my standard terminal workflow.
11. As a security-conscious user, I want AEGIS to accept messages and button taps only from my configured Telegram user ID inside a private chat (`chat.type == "private"` and `from.id == chat.id == allowed_user_id`), and silently ignore all other users and group chats, so that no unauthorized party can interact with my local agent or view command approvals.
12. As a security-conscious user, I want my Telegram bot token and allowed user ID stored outside any Git repository in a user-private configuration file with `0600` permissions (failing startup if `mode & 0o077 != 0`), so that credentials are never committed or readable by other local accounts.
13. As a Telegram user, I want file reads and in-workspace file edits to execute automatically while chatting with AEGIS, so that routine coding tasks proceed without per-edit confirmation prompts.
14. As a security-conscious user, I want file writes or edits targeting paths outside the attached workspace directory to be denied during Telegram turns, so that prompt injection or agent mistakes cannot overwrite Antigravity hooks, AEGIS scripts, or user dotfiles.
15. As a Telegram user, I want every shell command executed during a Telegram-driven turn to pause and send a Telegram message showing the full command (plus an `[UNSANDBOXED]` indicator when `BypassSandbox` is true) with Approve and Deny inline buttons, so that no shell command runs without my explicit confirmation.
16. As a Telegram user, I want the Telegram approval prompt to update its text with the outcome (`Approved`, `Denied`, `Cancelled`, or `Timed out (Denied)`) and remove its inline buttons once resolved, so that the chat preserves an unambiguous record and prevents duplicate taps.
17. As a Telegram user, I want unconfirmed shell commands to fail closed (return `"deny"`) after a bounded internal timeout (default 120 seconds, clamped strictly below the 150-second Antigravity hook timeout), so that a missed notification never allows a command to execute unattended.
18. As a Telegram user, I want the approval hook to fail closed (return `"deny"` with exit code `0`) on any IPC failure, malformed payload, or uncaught exception while running under AEGIS, so that broken local communication never bypasses confirmation.
19. As a Telegram user, I want the agent to ask clarifying questions in plain Telegram text rather than calling terminal-only multiple-choice UI tools (`ask_question`) during Telegram turns, so that turns do not stall on an unreachable terminal prompt.
20. As a Telegram user, I want Telegram to display the native typing indicator while AEGIS is working on my message, so that I know the agent is processing without intermediate log spam.
21. As a Telegram user, I want long agent responses exceeding Telegram's 4,096-character limit to split across sequential messages on newline and code-fence boundaries, with automatic plain-text retry if formatted parsing is rejected by Telegram, so that no response content is dropped.
22. As a Telegram user, I want messages sent while AEGIS is busy processing a turn to queue in FIFO order with a `Queued (#N)` acknowledgment, so that I can send follow-up instructions without interrupting an active turn.
23. As a Telegram user, I want to send `/cancel` on Telegram to terminate an active turn, deny any pending approval, and clear queued follow-up messages (reporting how many were cleared), so that I can stop an off-track run from my phone.
24. As a Telegram user, I want to send `/status` on Telegram at any time, so that I can inspect the attached workspace folder, conversation ID, busy or idle state, and queued message count.
25. As a Telegram user, I want to send photos and file attachments from Telegram (with or without a caption), so that AEGIS downloads them locally and provides their paths and my caption to the agent.
26. As a Telegram user, I want unsupported Telegram message types (such as voice notes, stickers, videos, or locations) to receive a brief reply stating that only text, photos, and files are supported, so that unsupported input is acknowledged explicitly.
27. As a Telegram user, I want the background bridge to recover with exponential backoff after transient network errors, HTTP 409 conflicts, HTTP 429 rate limits, or laptop sleep/wake cycles, so that temporary connectivity drops do not terminate the daemon.
28. As a user operating on local hardware without paid cloud services, I want AEGIS to use only Telegram's free long-polling Bot API, Python 3's standard library, and my existing Antigravity CLI account quota (consuming no agent quota while idle), so that running AEGIS adds no hosting or API fees.
29. As an Antigravity CLI user, I want `/bot-wakeup` to report the exact failing config key, permission violation, or Telegram API error (including HTTP 403 when `/start` has not been sent to the bot yet), so that first-time setup errors can be resolved without inspecting daemon logs.

## Implementation Decisions

### Architecture Overview

```mermaid
flowchart LR
  Phone["Telegram App (Private Chat)"] <-->|"HTTPS getUpdates / sendMessage"| Daemon["AEGIS Bridge Daemon (Python 3 stdlib)"]
  Skills["/bot-wakeup & /bot-sleep + tg-return"] -->|"flock + state.json + UDS/SIGTERM"| Daemon
  Daemon -->|"agy -p --resume <id> (stdin prompt + env)"| Agy["Headless agy Subprocess"]
  Agy -->|"PreToolUse stdin/stdout protojson"| Hook["Remote Approval Hook"]
  Hook <-->|"0600 Unix Domain Socket (NDJSON)"| Daemon
```

### Runtime & Transport Constraints

- **Runtime**: Python 3 standard library only; no external Python or Node packages.
- **Transport**: Outbound HTTPS long-polling (`getUpdates`) to the Telegram Bot API directly from the local workstation. No public IP, webhook server, or tunnel is required.
- **Idle Resource Usage**: While idle, only the Python polling loop runs; no Antigravity CLI subprocess or model invocation occurs until an authorized message arrives.
- **Shared Storage Roles**: All bridge runtime data (credentials config with `0600` permissions, persisted session state, rotating bridge log, Unix domain socket, lifecycle lockfile, and downloaded attachment inbox) resides under a dedicated user-private bridge directory inside the user's global Antigravity configuration root. Global skills (`/bot-wakeup`, `/bot-sleep`) and the global `PreToolUse` hook reside in the standard global Antigravity skills and hooks configuration locations; `tg-return` resides in the user-local binary directory on `PATH`.

### Core Modules & Responsibilities

- **Bridge Daemon**: Detached background process responsible for:
  - **Startup Flush & Polling**: On startup, drains stale updates via `getUpdates(offset=-1, timeout=0)` so messages sent before wakeup are never replayed, then long-polls with `timeout=30` and `allowed_updates=["message", "callback_query"]`. Recovers from transient network errors and HTTP `409 Conflict` using exponential backoff (capped at 30 seconds) and honors Telegram HTTP `429` `retry_after` headers.
  - **Private-Chat Single-User Authorization**: Validates `chat.type == "private"` and `from.id == chat.id == allowed_user_id` on every incoming message and callback query. All other updates (unauthorized users, group chats, `edited_message`, `channel_post`) are silently ignored.
  - **Non-Blocking Control Commands**: Handles `/sleep`, `/cancel`, and `/status` directly on the polling thread without waiting for the worker thread:
    - `/status`: Replies with attached folder, conversation ID, busy/idle state, and queued message count.
    - `/cancel`: When idle, replies `Nothing running`. When busy, sends `SIGTERM` to the active `agy` subprocess group (escalating to `SIGKILL` after 5 seconds), resolves pending approval requests with `"deny"`, clears queued follow-up messages, and reports cancellation plus the number of cleared queued messages.
    - `/sleep`: Triggers graceful daemon shutdown (aborting any active turn and pending approval with `"deny"`), sends an offline confirmation notice to Telegram, marks state `inactive`, and exits.
  - **FIFO Queue & Worker Execution**: Buffers incoming messages in a thread-safe FIFO queue (`Queued (#N)` acknowledgment when busy) and runs one headless Antigravity turn at a time in the attached working directory.
  - **Typing Heartbeat**: Refreshes Telegram `sendChatAction` (`typing`) periodically while a worker turn is active; network errors from `sendChatAction` are logged and swallowed without terminating the turn.
  - **Attachment Handling**: Downloads incoming photos (highest-resolution variant) and documents via `getFile` into the local inbox directory using collision-safe prefixed filenames (`<timestamp>_<update_id>_<sanitized_name>`). Rejects files exceeding Telegram's 20 MB `getFile` limit with an explicit user error reply. Prepends attachment path(s) and caption into the prompt sent to `agy`. Multi-photo albums (`media_group_id`) are processed per update (album coalescing is out of scope). Clears inbox files on bridge wakeup and sleep to bound disk usage.
  - **Unsupported Message Types**: Replies with a short notice stating only text, photos, and files are supported when receiving `voice`, `audio`, `sticker`, `video`, `video_note`, `animation`, `location`, `contact`, or `poll` messages.
  - **Concurrent Local IPC Server**: Listens on a `0600` Unix domain socket inside the user-private bridge directory using a thread-per-connection server speaking newline-delimited JSON, allowing parallel `run_command` tool calls within a single turn to request approvals concurrently without deadlocking.
  - **Logging & Secret Redaction**: Writes logs through a size-bounded rotating file handler and redacts `bot_token` from all log entries and exception traces before writing.

- **Lifecycle Controller (Wakeup / Sleep / Handoff)**:
  - Serializes all wakeup, sleep, and handoff transitions using an exclusive advisory file lock (`fcntl.flock`) to prevent concurrent startup/shutdown races.
  - **Wakeup**: Validates credentials config exists, parses cleanly, and passes `mode & 0o077 == 0` (failing with the failing key or a `chmod 600` remediation message). If `state.json` reports an active daemon, verifies PID identity (via local IPC shutdown or `/proc/<pid>/cmdline`) before sending `SIGTERM` (5-second grace period, then `SIGKILL`) so recycled OS PIDs are never signaled. Spawns the new detached daemon, waits up to 10 seconds on a startup readiness handshake confirming Telegram `getMe` succeeded and the UDS is bound (propagating invalid-token HTTP `401` or first-run HTTP `403` errors directly to the caller), atomically writes `state.json`, and sends the connection or handoff notice (`AEGIS connected to: <folder>` or `AEGIS switched to: <folder>`) to Telegram. During handoff, the replaced daemon's `SIGTERM` handler does not overwrite the new `state.json` or emit a spurious offline notice.
  - **Sleep**: Acquires the lifecycle lock, verifies and stops the active daemon PID (5-second grace -> `SIGKILL`), updates `state.json` to `active: false` while retaining `conversation_id` and `cwd` for `tg-return`, sends an offline notice to Telegram if triggered locally, and prints `agy -r <conversation_id>` (noting `-r` is the short alias for `--resume`).

- **Global Antigravity Skills (`/bot-wakeup` and `/bot-sleep`)**:
  - Installed in the global Antigravity skills directory so they register automatically as `/bot-wakeup` and `/bot-sleep` slash commands.
  - `/bot-wakeup` reads the `ANTIGRAVITY_CONVERSATION_ID` environment variable (injected by Antigravity CLI into shell commands; fails with an explicit error if unset) and the current working directory, then invokes the lifecycle controller outside the terminal sandbox so the detached daemon has HTTPS access to Telegram.
  - `/bot-sleep` invokes the lifecycle controller's sleep action and displays the resume command.

- **Terminal Return Shortcut (`tg-return`)**:
  - Executable script in the user-local binary directory on `PATH`.
  - Reads persisted session metadata from `state.json`. Exits non-zero with a diagnostic message if no prior session exists or if the saved `cwd` no longer exists on disk. Otherwise stops any active bridge daemon via the lifecycle controller, changes directory into `cwd`, and `exec`s `agy -r <conversation_id>`.

- **Remote Approval Hook (`PreToolUse`)**:
  - Registered in the global Antigravity hooks configuration with a 150-second outer hook timeout and matcher covering `run_command|write_file|edit_file` (plus non-read-only external/MCP tools during Telegram sessions).
  - **No Global `PreInvocation` Hook**: Telegram formatting and plain-text-question instructions (telling the agent to keep replies concise and ask clarifying questions in plain text instead of calling `ask_question`) are prepended directly by the Bridge Daemon to the prompt passed to `agy -p`, avoiding a second global hook on every normal terminal session.
  - **Bridge Isolation**: Immediately checks `AGY_TELEGRAM_BRIDGE=1`. When absent (all normal terminal sessions), exits `0` emitting `{}` with no IPC or network calls.
  - **Workspace Write Guard**: When `AGY_TELEGRAM_BRIDGE=1` and the tool is `write_file` or `edit_file`, resolves the target path (`toolCall.args.Path`) against the attached `cwd`: auto-allows (`{"decision": "allow"}`) if inside `cwd`, and hard-denies (`{"decision": "deny", "reason": "Writes outside workspace are disabled via Telegram"}`) if outside `cwd`.
  - **Shell Command & Non-Read-Only Tool Gating**: When `AGY_TELEGRAM_BRIDGE=1` and the tool is `run_command`, reads `toolCall.args.CommandLine` and `toolCall.args.BypassSandbox` from stdin camelCase protojson, sends an approval request over the `0600` Unix socket (`AGY_TELEGRAM_IPC_SOCKET`), and waits up to `AGY_TELEGRAM_APPROVAL_TIMEOUT` seconds tracked via `time.monotonic()`.
  - **Fail-Closed Guarantee**: Once `AGY_TELEGRAM_BRIDGE=1` is detected, the entire hook runs inside a top-level `try/except BaseException` block. On internal timeout (strictly clamped to `[5, 135]` seconds, below the 150-second outer hook timeout), IPC disconnect, or any internal error, the hook exits `0` emitting valid protojson `{"decision": "deny", "reason": "..."}`. When an approval times out or the hook disconnects, the bridge edits the Telegram message to append `Timed out (Denied)` and clears the inline buttons.

### Antigravity Headless Execution Contract

- Each queued Telegram message runs in a fresh subprocess: `agy -p --resume <conversation_id> --output-format json --mode accept-edits` in the saved `cwd`, passing the wrapped prompt via stdin (or after `--`) to prevent CLI flag injection from messages starting with `-` and to avoid `ARG_MAX` limits.
- Child processes receive `AGY_TELEGRAM_BRIDGE=1`, `AGY_TELEGRAM_IPC_SOCKET=<socket_path>`, and `AGY_TELEGRAM_APPROVAL_TIMEOUT=<clamped_seconds>`.
- On non-zero exit, invalid JSON stdout, or empty output, the bridge sends a concise error notice to Telegram (redacting any sensitive values) and continues processing subsequent turns.
- **Pre-Implementation Verification Gate (Phase 0)**: Before writing bridge code, run a smoke test against the installed `agy` binary to verify: (1) exact `agy -p --output-format json` stdout field containing the final assistant reply, (2) `PreToolUse` `"deny"` enforcement under `--mode accept-edits` (and behavior of non-edit tools in print mode), and (3) that `PreToolUse` hooks can connect to a local Unix domain socket under the user's home directory without sandbox interference.

### Data Contracts & Schemas

#### Credentials Config (`0600` JSON)

| Field | Type | Required | Constraints / Notes |
| :--- | :--- | :--- | :--- |
| `bot_token` | string | Yes | Telegram Bot API token from `@BotFather`. |
| `allowed_user_id` | integer | Yes | Sole authorized Telegram user ID (private chat only). |
| `approval_timeout_seconds` | integer | No | Default `120`; strictly clamped to `[5, 135]` (below 150s outer hook timeout). |

#### Session State Store (`state.json`, atomic write-and-rename)

| Field | Type | Notes |
| :--- | :--- | :--- |
| `active` | boolean | `true` while bridge daemon is running, `false` when inactive. |
| `pid` | integer or null | Active daemon PID (`null` when inactive). |
| `conversation_id` | string | Attached Antigravity conversation ID (retained after sleep for `tg-return`). |
| `cwd` | string | Attached workspace working directory (retained after sleep for `tg-return`). |
| `ipc_socket` | string or null | Path to active `0600` Unix domain socket (`null` when inactive). |
| `started_at` | string (ISO-8601) | Last wakeup timestamp. |

#### Local Approval IPC (Newline-Delimited JSON over `0600` UDS)

| Direction | Fields |
| :--- | :--- |
| Request (Hook -> Bridge) | `request_id` (16-char hex), `tool_name` (string), `command` (string), `bypass_sandbox` (boolean), `cwd` (string) |
| Response (Bridge -> Hook) | `decision` (`"allow"` or `"deny"`), `reason` (string) |

- Inline keyboard `callback_data` uses `approve:<16-char-hex>` / `deny:<16-char-hex>` (24 bytes, well within Telegram's 64-byte limit).
- If a shell command exceeds 3,500 characters, the bridge sends the full command text in preceding chunk message(s) before posting the Approve/Deny button message so trailing command text is never truncated out of view.
- Tapping a resolved or expired button triggers `answerCallbackQuery` with `Already resolved` and performs no action.

### Response Formatting & Chunking

- Outgoing agent replies are split under 4,000 characters (below Telegram's 4,096-character limit) on newline boundaries, tracking open Markdown fenced code blocks so a split closes and reopens fences cleanly across chunks.
- Chunks are sent using Telegram `HTML` (converted from standard Markdown) or plain Markdown; if Telegram returns HTTP `400` (entity parse error), the bridge immediately retries that chunk with no `parse_mode` (plain text) so output is never dropped.

### First-Time Setup Prerequisites

1. Create the **AEGIS** bot via `@BotFather` and copy `bot_token`.
2. Obtain the user's numeric Telegram `allowed_user_id` and send `/start` to the new bot in a private chat (required by Telegram before the bot can initiate messages; otherwise `sendMessage` returns HTTP `403 Forbidden`).
3. Create the `0600` credentials config with `bot_token` and `allowed_user_id`.

## Alternatives Considered

| Decision | Chosen Approach | Rejected Alternatives & Why Rejected |
| :--- | :--- | :--- |
| Session Integration Model | Detached `agy -p --resume` handoff daemon | **In-session live TUI wake loop**: dies when terminal closes, incurs extra tool turns to re-arm listener, stops listening on unexpected turn termination. **Separate dedicated Telegram daemon**: loses pre-wakeup conversation context from the active terminal session. |
| Telegram Transport | Local outbound HTTPS long-polling (`getUpdates`) | **Webhooks + VPS / Cloudflare Tunnel / ngrok**: adds cloud hosting, tunnel maintenance, public attack surface, or recurring costs while violating zero-infrastructure requirements. |
| Implementation Runtime | Python 3 standard library | **Third-party Python/Node Telegram SDKs**: adds external package installation, virtualenv/node_modules drift, and dependency maintenance for a narrow HTTP API surface. |
| Local Hook IPC | `0600` Unix domain socket (NDJSON) | **Localhost TCP HTTP + env `auth_token`**: opens a local TCP port and adds bespoke shared-secret env management (`auth_token` in child env provides no real boundary over OS `0600` socket permissions). |
| Headless Permission Model | `--mode accept-edits` + path-scoped `PreToolUse` | **`--dangerously-skip-permissions` + `run_command`-only gate**: leaves out-of-workspace file writes (including hooks/dotfiles) and destructive MCP tools unguarded. |
| Telegram Context Injection | Daemon prompt wrapper | **Second global `PreInvocation` hook**: spawns Python on every normal terminal turn solely to check `AGY_TELEGRAM_BRIDGE=1` and return `{}`. |

## Risks, Limits & Mitigations

| Risk / Limit | Impact | Mitigation |
| :--- | :--- | :--- |
| **Antigravity user `PreToolUse` hooks fail open on timeout or non-zero exit** | Unapproved shell command could execute if hook crashes or exceeds 150s. | Clamp internal timeout to `[5, 135]`s tracked with `time.monotonic()`, wrap hook in top-level `try/except BaseException`, always exit `0` with `{"decision": "deny"}` on any failure. |
| **Prompt injection via repo files or attachments** | Malicious content could attempt out-of-workspace writes (disabling hooks/editing dotfiles) or shell execution. | Hard-deny `write_file`/`edit_file` outside `cwd` in `PreToolUse`; require explicit Telegram Approve/Deny with full command display for every `run_command`. |
| **Same-UID local threat model** | Any process running as the same Linux user can read `0600` files or connect to a `0600` UDS. | Accepted baseline for a local single-user workstation tool; cross-user isolation is enforced via `0600` permissions on config, socket, and private directory. |
| **Split-brain TUI + Telegram writes** | Typing in an open TUI window while AEGIS runs `agy -p --resume` on the same conversation can cause stale UI or concurrent writes. | Wakeup notice warns not to type in the old TUI while active; `tg-return` stops the bridge before resuming the TUI. |
| **Mid-turn shutdown on `/sleep` or handoff** | Abrupt kill during an active turn could interrupt file edits. | Send `SIGTERM` to the active `agy` process group with a 5-second grace period before `SIGKILL` and immediately deny pending approvals. |
| **Bot token leakage in error logs** | Python `urllib` exceptions include full Telegram request URLs containing `bot_token`. | Redact `bot_token` across all log formatters/handlers; bound log disk growth via `RotatingFileHandler`. |
| **Telegram API limits (4,096 chars, 20 MB files, 64B callback, first-run HTTP 403)** | Dropped messages, failed downloads, truncated commands, or confusing first-run failure. | Code-fence-aware chunking + plain-text retry; reject >20 MB attachments with error notice; send full oversized commands prior to approval message; 16-char hex `request_id`; actionable HTTP 403 `/start` error. |
| **First-run terminal sandbox approval** | `/bot-wakeup` requires outbound HTTPS access outside the terminal sandbox. | User approves the wakeup command once and can save it via "Always Allow". |
| **Workstation sleep / Wi-Fi drops** | Stale sockets or paused timers during laptop suspend. | Exponential backoff on `getUpdates` errors; `time.monotonic()` timeout tracking (pending approvals interrupted by sleep fail closed on wake). |

## Testing Decisions

### What Makes a Good Test

- Tests verify observable behavior across HTTP, Unix domain socket, process exit code, filesystem, and stdin/stdout boundaries rather than internal helper functions or mock-heavy internals.
- Every safety invariant (private-chat + user-ID rejection, out-of-workspace write denial, fail-closed timeout denial, fail-closed IPC error denial, normal terminal isolation when `AGY_TELEGRAM_BRIDGE` is unset) must be asserted via concrete outputs and exit codes.

### Test Seams

1. **Primary Seam — End-to-End Bridge Boundary (Mock Telegram HTTP Server + Stub `agy` Binary)**
   - Inject test boundaries via environment variables (`AGY_TELEGRAM_API_BASE`, `AGY_BIN`, `AGY_TELEGRAM_STATE_DIR`, plus short poll/typing/backoff timer overrides for deterministic fast tests).
   - Exercise the real daemon, lifecycle controller, UDS IPC server, and hook binary across:
     - Wakeup readiness, `AEGIS connected to` notice, auto-handoff from an active bridge PID (verifying replaced daemon does not overwrite new `state.json` or send spurious offline notice), and startup diagnostics (missing config, invalid JSON, `0644` permissions failure, HTTP `401` bad token, HTTP `403` missing `/start`).
     - Stale-update startup drain (pre-wakeup updates are not replayed).
     - Authorization: messages and callback taps from unauthorized users or group chats (`chat.type != "private"`) are silently ignored.
     - Text turn round-trip: message -> typing indicator -> stub `agy` invoked with `--resume <id>`, `cwd`, stdin prompt (including `-flag`-prefixed text), and Telegram context wrapper -> chunked reply under 4,096 chars + plain-text fallback on HTTP `400`.
     - Attachment turn: photo/document downloaded via `getFile` with collision-safe name and passed to stub `agy`; >20 MB attachment returns explicit error; unsupported message types (`voice`, `sticker`) receive explanatory reply; `edited_message` silently ignored; inbox cleared on sleep/wakeup.
     - FIFO queueing: mid-turn message receives `Queued (#1)` and runs after the first turn completes.
     - Remote approvals & write guard: stub `agy` invokes the real `PreToolUse` hook -> out-of-workspace `write_file`/`edit_file` is hard-denied without prompting; in-workspace edit is auto-allowed; `run_command` posts full command (chunking oversized commands >3,500 chars and showing `[UNSANDBOXED]` when `BypassSandbox: true`) with `[Approve]`/`[Deny]` buttons -> verify approve tap (`allow` + message edited + buttons removed), deny tap (`deny` + message edited), expired/duplicate tap (`Already resolved`), and timeout (`deny` before outer timeout + `Timed out (Denied)` message edit).
     - Parallel `run_command` approvals in one turn handled concurrently over UDS without deadlock.
     - Control commands: `/status`, `/cancel` (aborts active turn, denies pending approval, clears queue, replies `Nothing running` when idle), `/sleep` (graceful shutdown + `inactive` state).
     - Resilience & redaction: mock Telegram injects `502`, `409`, `429 retry_after`, and connection drops -> daemon recovers; verify `bot_token` never appears in bridge logs.

2. **Secondary Seam — Hook Isolation & `tg-return` CLI Boundary**
   - Invoke the real `PreToolUse` hook over stdin/stdout *without* `AGY_TELEGRAM_BRIDGE=1` -> verify exit `0` and `{}` with zero socket/network activity.
   - Invoke the real `PreToolUse` hook *with* `AGY_TELEGRAM_BRIDGE=1` against a dead/missing UDS or malformed stdin -> verify exit `0` and `{"decision": "deny", "reason": "..."}`.
   - Invoke `tg-return` against test state + stub `agy` -> verify it stops an active bridge PID, changes to `cwd`, and runs `agy -r <conversation_id>`, and exits non-zero with an actionable message if state is missing or `cwd` no longer exists.

3. **Phase-0 Live CLI Compatibility Smoke Check**
   - Run a targeted check against the installed `agy` binary to verify `agy -p --output-format json` stdout schema, `PreToolUse` `"deny"` enforcement under `--mode accept-edits`, and UDS connectivity from inside a `PreToolUse` hook.

### Prior Art

- No existing test suite exists in the user home workspace; tests use Python's built-in `unittest` module (`python3 -m unittest`) so they run with zero external dependencies.

## Out of Scope

- **Mid-Turn Live Terminal Attachment**: `/bot-wakeup` hands off at turn boundaries; it does not attach to or stream an already-running terminal turn.
- **Live TUI Screen Synchronization**: An already-open terminal window running `agy` will not live-refresh messages exchanged on Telegram; returning uses `tg-return` or `agy -r <id>`.
- **Voice Note Transcription**: Audio/voice messages are not transcribed.
- **Multi-User or Group Chat Support**: Only a single private chat with `allowed_user_id` is supported.
- **In-Workspace File Edit Approval Prompts**: Workspace reads and in-workspace edits auto-allow during Telegram turns.
- **Live Step-by-Step Progress Streaming**: Only Telegram's typing indicator, approval prompts, and final responses are sent.
- **Multi-Photo Album Coalescing**: Media-group updates are processed individually rather than debounced into a single turn.
- **Switching or Creating Projects from Telegram**: Changing workspaces is done by running `/bot-wakeup` from the target project's terminal session.
- **Cloud Hosting, Webhooks, or Paid Services**: No VPS, tunnels, or paid tiers.

## Further Notes

- **Bot Naming**: The Telegram bot is named **AEGIS** in `@BotFather` and in Telegram status/connection notices.
- **Non-Shell / MCP Tool Policy Default**: Under `--mode accept-edits`, non-read-only external/MCP tools default to the same Telegram Approve/Deny gate as `run_command` (fail-closed) unless adjusted by the user.
