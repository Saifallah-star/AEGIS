# AEGIS Telegram Bridge — Architecture & Walkthrough

This document explains how the **AEGIS Telegram Bridge** connects an active Antigravity CLI (`agy`) conversation to a private Telegram bot chat (**AEGIS**), why key security and lifecycle decisions were made, and how a full away-from-desk session works end to end.

> **Status**: Goldfish-audited design specification and architecture guide (tracked in GitHub Issue `#11`, ready for `/to-tickets` decomposition and implementation).
>
> **Canonical references**:
> - Formal Spec: [docs/designs/telegram-bridge.md](./designs/telegram-bridge.md) (GitHub Issue `#11`)
> - Domain vocabulary: [GLOSSARY.md](../GLOSSARY.md)
> - Architectural Decision Records: [ADR 0004](./adr/0004-detached-telegram-bridge-and-uds-ipc.md) · [ADR 0005](./adr/0005-fail-closed-remote-command-approvals.md)

---

## 1. What the Telegram Bridge Is (and How It Coexists with Terminal `agy`)

Normal Antigravity CLI sessions run strictly in your local terminal. The **Telegram Bridge** is an optional, detached local Python 3 standard-library daemon that takes a **Turn-Boundary Handoff** of your current conversation ID and working directory when you run `/bot-wakeup`, letting you close your terminal and continue the same conversation from Telegram on your phone.

- **Zero infrastructure cost**: Uses Telegram's free outbound HTTPS long-polling API (`getUpdates`) directly from your workstation—no VPS, cloud hosting, domain, or webhook tunnel, and zero Antigravity quota consumed while idle.
- **No interference when inactive**: The remote **Approval Gate** (`PreToolUse` hook) activates only when `AGY_TELEGRAM_BRIDGE=1` is injected by the bridge daemon. Normal terminal sessions immediately exit `{}` with no network calls, Telegram prompts, or approval changes.
- **Single bot, single private chat**: Every session connects through one Telegram bot (**AEGIS**) locked to your private chat (`chat.type == "private"` and `from.id == chat.id == allowed_user_id`), sending a short `AEGIS connected to: <folder>` notice on wakeup.

---

## 2. System Architecture & Approval Gate

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                             Developer / User                            │
│  agy Chat:  /bot-wakeup  |  /bot-sleep                                  │
│  Terminal:  tg-return  (stops bridge, cd <cwd>, exec agy -r <id>)       │
│  Telegram:  Text / Photos / Files  |  /status  |  /cancel  |  /sleep    │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ HTTPS long-polling (getUpdates / sendMessage)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│          Detached Python 3 Stdlib Bridge Daemon (AEGIS)                 │
│  • Private-chat single-user allowlist (chat.type=="private", user_id)   │
│  • Drains stale pre-wakeup updates; backoff on 409 / 429 / Wi-Fi drops  │
│  • Non-blocking /status, /cancel, /sleep on polling thread              │
│  • FIFO message queue + typing heartbeat + code-fence-aware chunking    │
│  • Downloads photos/files (<=20 MB) to local inbox; redacts bot_token   │
│  • Thread-per-connection 0600 Unix Domain Socket IPC server (NDJSON)    │
└──────────┬──────────────────────────────────────────────────▲───────────┘
           │ spawns per turn:                                 │ 0600 UDS
           │ agy -p --resume <id> --output-format json        │ NDJSON
           │ --mode accept-edits (prompt via stdin)           │ approval
           │ env: AGY_TELEGRAM_BRIDGE=1                       │ request/
           │      AGY_TELEGRAM_IPC_SOCKET=<path>              │ decision
           │      AGY_TELEGRAM_APPROVAL_TIMEOUT=<5..135>      │
           ▼                                                  │
┌─────────────────────────────────────────┐     ┌─────────────┴───────────┐
│        Headless agy Subprocess          │────▶│  PreToolUse Hook        │
│  • In-workspace reads/edits auto-allow  │     │  • Inactive if env!=1   │
│  • Prompt wrapper avoids ask_question   │     │  • Deny writes != cwd   │
│  • Process-group SIGTERM on /cancel     │     │  • Gate run_command &   │
│                                         │     │    external/MCP tools   │
│                                         │     │  • Fail-closed (<=135s) │
└─────────────────────────────────────────┘     └─────────────────────────┘
```

### Local Runtime Storage Roles

All bridge runtime files live in a user-private directory under the global Antigravity configuration root:

| Artifact | Permissions | Purpose |
| :--- | :--- | :--- |
| Credentials config | `0600` (validated at startup; fails if `mode & 0o077 != 0`) | Stores `bot_token`, `allowed_user_id`, and optional `approval_timeout_seconds` (clamped `[5, 135]`) outside any Git repo |
| `state.json` (**Bridge State**) | Owner-only (atomic write-and-rename) | Persists `active`, `pid`, `conversation_id`, `cwd`, `ipc_socket`, and `started_at` across wakeup/sleep cycles so `tg-return` always knows the last session |
| Lifecycle lockfile | Owner-only (`fcntl.flock`) | Serializes `/bot-wakeup`, `/bot-sleep`, auto-handoff, and `tg-return` transitions to prevent TOCTOU races |
| Unix domain socket | `0600` | Thread-per-connection NDJSON channel between `PreToolUse` hooks and the bridge daemon |
| Attachment inbox | Owner-only | Temporary collision-safe storage (`<timestamp>_<update_id>_<name>`) for Telegram photos/files; cleared on wakeup and sleep |
| Rotating bridge log | Owner-only | Size-bounded `RotatingFileHandler` output with `bot_token` redacted from all entries and exception traces |

---

## 3. Command Reference

### From Antigravity CLI & Terminal

| Command | Where | Behavior |
| :--- | :--- | :--- |
| `/bot-wakeup` | `agy` chat (global skill) | Captures `ANTIGRAVITY_CONVERSATION_ID` + `cwd`, hands off cleanly if an older bridge is active, starts the detached daemon, validates `getMe` + UDS readiness, and sends `AEGIS connected to: <folder>` on Telegram |
| `/bot-sleep` | `agy` chat (global skill) | Stops the active bridge daemon (`SIGTERM` + 5s grace -> `SIGKILL`), marks state `inactive`, and prints `agy -r <conversation_id>` |
| `tg-return` | Any shell (`~/.local/bin/`) | Reads `state.json`, stops any active bridge daemon, `cd`s into the saved `cwd`, and `exec`s `agy -r <conversation_id>` |

### From Telegram Private Chat (AEGIS)

| Input / Command | Behavior |
| :--- | :--- |
| Plain text / Photo / File (`<=20 MB`) | Runs a turn on the attached conversation (or queues with `Queued (#N)` if busy) while showing Telegram's `typing...` indicator |
| `/status` | Reports attached folder, conversation ID, busy/idle state, and queued message count immediately |
| `/cancel` | Terminates the active `agy` subprocess group, denies any pending approval, clears queued messages (reporting count), or replies `Nothing running` when idle |
| `/sleep` | Aborts any active turn/approval, sends an offline confirmation notice, marks state `inactive`, and exits the daemon |
| Unsupported types (`voice`, `sticker`, `video`, etc.) | Replies briefly stating only text, photos, and files are supported (`edited_message` and `channel_post` are silently ignored) |

---

## 4. Why We Made Specific Decisions

| Decision | Why We Chose It | Alternative Rejected & Risk Avoided | ADR |
| :--- | :--- | :--- | :--- |
| **Detached `agy -p --resume` handoff** | Survives closing the terminal, preserves prior session history, zero idle quota burn, and makes `/cancel` deterministic. | **In-session wake loop** dies with the terminal and burns turns re-arming. **Separate daemon** loses terminal context. | [ADR 0004](./adr/0004-detached-telegram-bridge-and-uds-ipc.md) |
| **Outbound HTTPS long-polling (`getUpdates`) + Python 3 stdlib** | Free, local-only, zero external dependencies, works behind home NAT/Wi-Fi. | **Webhooks + VPS/tunnel** adds cost and public exposure. **Third-party SDKs** add dependency drift. | [ADR 0004](./adr/0004-detached-telegram-bridge-and-uds-ipc.md) |
| **`0600` Unix domain socket (thread-per-connection NDJSON)** | OS owner-only access, zero open TCP ports, handles parallel `run_command` tool calls without deadlocking. | **Localhost TCP + env `auth_token`** opens a local port and provides no real boundary over `0600` UDS. | [ADR 0004](./adr/0004-detached-telegram-bridge-and-uds-ipc.md) |
| **`--mode accept-edits` + out-of-workspace write guard** | Auto-allows routine workspace edits while blocking prompt injection from touching `~/.gemini/config/hooks.json`, AEGIS scripts, or dotfiles. | **`--dangerously-skip-permissions` + `run_command`-only gate** leaves external file writes and destructive MCP tools unguarded. | [ADR 0005](./adr/0005-fail-closed-remote-command-approvals.md) |
| **Clamped `[5, 135]`s monotonic timeout + top-level fail-closed wrapper** | Antigravity user `PreToolUse` hooks fail *open* on outer timeout (150s) or non-zero exit; strict clamping + `try/except BaseException` ensures missed or broken approvals always exit `0` with `"deny"`. | **Unbounded user timeout** lets `>=150s` silently invert fail-closed safety into fail-open execution. | [ADR 0005](./adr/0005-fail-closed-remote-command-approvals.md) |
| **Daemon prompt wrapper instead of global `PreInvocation` hook** | Injects Telegram conciseness / plain-text-question rules only on Telegram turns with zero extra global hook overhead in normal terminal sessions. | **Global `PreInvocation` hook** spawns Python on every normal CLI turn solely to exit `{}`. | [ADR 0005](./adr/0005-fail-closed-remote-command-approvals.md) |

---

## 5. End-to-End Walkthrough

1. **One-Time Setup**:
   - Message `@BotFather` on Telegram, create a bot named **AEGIS**, and copy `bot_token`.
   - Send `/start` to your new **AEGIS** bot in a private chat (required by Telegram before the bot can message you; otherwise startup reports HTTP `403` with a `/start` reminder).
   - Save `bot_token` and your numeric `allowed_user_id` into the `0600` credentials config.
2. **Step Away from Your Desk (`/bot-wakeup`)**:
   - Mid-investigation inside `agy`, type `/bot-wakeup`.
   - The lifecycle controller starts the detached daemon pinned to your current `ANTIGRAVITY_CONVERSATION_ID` and `cwd`. Your phone pings: `AEGIS connected to: <project-folder>`. You can close your terminal.
3. **Continue & Confirm from Telegram**:
   - Send a text question or screenshot from your phone. Telegram shows `typing...`.
   - When the agent proposes `git status` or `pytest`, AEGIS sends a Telegram message with the full command (and `[UNSANDBOXED]` if `BypassSandbox: true`) plus **[Approve]** and **[Deny]** buttons.
   - You tap **Approve**; the message edits to `Approved` (clearing buttons), the command executes, and the final answer arrives cleanly chunked under 4,096 characters.
4. **Return to Your Laptop (`tg-return`)**:
   - Send `/sleep` from Telegram on your way back (or skip straight to your terminal) and run `tg-return`.
   - `tg-return` stops the bridge if still running, `cd`s into your project folder, and reopens `agy -r <conversation_id>` with every Telegram exchange already in your conversation history.
