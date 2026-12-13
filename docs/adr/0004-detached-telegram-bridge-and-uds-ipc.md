# 0004: Detached Telegram Bridge Daemon and `0600` Unix Domain Socket IPC

## Status
accepted

## Context
Antigravity CLI (`agy`) users stepping away from their workstation need two-way remote access to their active conversation from Telegram without paying for cloud hosting, keeping a terminal window open, or losing pre-wakeup conversation context. The bridge must also coordinate remote shell-command approvals between headless `agy` subprocesses and the Telegram polling loop on the same local machine.

## Decision
The **Telegram Bridge** (**AEGIS**) runs as a detached local **Python 3 standard library** daemon paired with global slash-command skills (`/bot-wakeup`, `/bot-sleep`) and a terminal shortcut (`tg-return`):

- **Turn-Boundary Handoff (`agy -p --resume`)**: `/bot-wakeup` captures `ANTIGRAVITY_CONVERSATION_ID` and the active working directory, stops any older active bridge PID safely (auto-handoff), and launches a detached daemon pinned to that conversation. Each queued Telegram message runs in a fresh `agy -p --resume <conversation_id> --output-format json` subprocess with the prompt passed via stdin (or after `--`), preserving full prior history while making `/cancel` deterministic via subprocess-group termination.
- **Outbound Long-Polling (`getUpdates`)**: The daemon polls Telegram's Bot API directly over HTTPS (`timeout=30`, startup stale-update drain via `getUpdates(offset=-1, timeout=0)`, exponential backoff on transient errors/`409`, and `429 retry_after` compliance). Zero VPS, domain, webhook tunnel, or third-party SDK dependencies are needed, and zero Antigravity quota is consumed while idle.
- **`0600` Unix Domain Socket IPC**: Local approval coordination between Antigravity's `PreToolUse` hook and the bridge daemon uses a thread-per-connection Unix domain socket with `0600` permissions inside the user-private bridge directory speaking newline-delimited JSON. OS file permissions provide owner-only access without opening a localhost TCP port or passing a bespoke shared-secret token in child environments.
- **Lifecycle Safety**: Wakeup, sleep, handoff, and `tg-return` transitions are serialized with an exclusive `fcntl.flock` lockfile, verify PID identity (local IPC shutdown or `/proc/<pid>/cmdline`) before signaling (`SIGTERM` + 5-second grace -> `SIGKILL`), atomically persist `state.json`, and redact `bot_token` from rotating logs.

## Considered Options
- **In-Session Live TUI Wake Loop**: Shares live terminal rendering, but dies if the terminal window closes, incurs extra model tool calls to re-arm the listener after every reply, and stops listening on unexpected turn termination.
- **Dedicated Separate Telegram Daemon**: Cleanly isolated from terminal sessions, but discards in-flight conversation context from the terminal session the user was just working in.
- **Webhooks + Cloud Host / Tunnel (VPS, Cloudflare Tunnel, ngrok)**: Eliminates long-polling, but introduces hosting/tunnel maintenance, public attack surface, or recurring costs.
- **Localhost TCP HTTP Server + Env `auth_token`**: Simpler with `urllib.request`, but opens a local TCP port and adds security-theater env-token management (child commands inherit env and same-UID processes can read `/proc/<pid>/environ`).
- **Detached `agy -p --resume` Daemon + `0600` UDS IPC (Chosen)**: Survives closing the terminal, preserves prior conversation history, avoids paid infrastructure and external packages, and supports concurrent parallel tool-call approvals cleanly.

## Consequences
- An already-open TUI terminal window will not live-refresh messages exchanged on Telegram; returning to the terminal uses `tg-return` (or `agy -r <conversation_id>`).
- `/bot-wakeup` requires one-time user approval to run outside the terminal sandbox so the detached daemon has outbound HTTPS access to Telegram.
- The bridge must handle local workstation realities: Wi-Fi drops, laptop sleep/wake cycles, stale PIDs after reboots, and inbox/log disk bounds.
