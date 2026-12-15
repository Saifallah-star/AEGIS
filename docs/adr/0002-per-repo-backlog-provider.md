# 0002: Per-Repository Configurable Backlog Provider

## Status
accepted

## Context
Target repositories adopting AEGIS do not all share the same issue tracker (some use GitHub Issues, others use local markdown files or external trackers). Hardcoding a single provider would limit portability of the repo template kit.

## Decision
The backlog source of truth is selected **per repository during `/aegis-setup`** and accessed by the **Harness** through a repository-scoped provider configuration rather than a single hardcoded tracker. Version 1 ships with two providers:

- **GitHub Issues** (via `gh` CLI): Enforces a strict **Ready Ticket** gate (`ready-for-agent` label, linked **Spec**, all declared `blocked-by` Tickets closed/merged) plus a **maintainer allowlist check** verifying the actor who applied `ready-for-agent` is authorized before claiming.
- **Local Markdown Tickets**: Enforces the same Ready Ticket preconditions while keeping Ticket markdown files **read-only during Harness runs**. Transient runtime state (`in-progress`, `completed`, `escalated`, branch/PR metadata) lives in gitignored `.aegis/state.json` paired with `.aegis/locks/`, preventing git merge conflicts across parallel worktrees and avoiding dirty edits in the developer's main working tree.

## Considered Options
- **GitHub Issues only**: Lowest initial complexity and direct alignment with `gh` CLI, but blocks offline or non-GitHub repositories.
- **Local markdown files only**: Zero API auth and works offline, but mutating Ticket markdown files during parallel execution introduces git merge conflicts or dirties the main working tree.
- **Per-repo configurable provider with isolated local runtime state (Chosen)**: Preserves portability across repositories via a minimal ticket-state contract (list ready, claim, link PR, comment/escalate) while keeping parallel worktrees conflict-free on Local Markdown repos.
