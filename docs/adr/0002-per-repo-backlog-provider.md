# 0002: Per-Repository Configurable Backlog Provider

## Status
accepted

## Context
Target repositories adopting AEGIS do not all share the same issue tracker (some use GitHub Issues, others use local markdown files or external trackers). Hardcoding a single provider would limit portability of the repo template kit.

## Decision
The backlog source of truth is selected **per repository during `/aegis-setup`** and accessed by the harness through a repository-scoped provider configuration rather than a single hardcoded tracker.

## Considered Options
- **GitHub Issues only**: Lowest initial complexity and direct alignment with `gh` CLI, but blocks offline or non-GitHub repositories.
- **Local markdown files only**: Zero API auth and works offline, but introduces git merge conflicts on concurrent ticket claims and disconnects from PR workflows.
- **Per-repo configurable provider (Chosen)**: Preserves portability across repositories at the cost of defining a minimal, consistent ticket-state contract (list ready, claim, link PR, comment/escalate) across supported backends.
