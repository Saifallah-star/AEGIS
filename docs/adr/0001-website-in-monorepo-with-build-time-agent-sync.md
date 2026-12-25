---
status: accepted
---

# Host AEGIS Showcase Site in `website/` with Build-Time `.agents/` Sync

We will place the six-route AEGIS Showcase Site inside this repository under `website/` using Vite, React, and TypeScript, deployed to GitHub Pages via GitHub Actions, with a build-time generator script that reads `.agents/skills/*/SKILL.md` and `.agents/agents/*/agent.md` directly.

## Considered Options

- **Separate repository (`aegis-web`)**: Keeps `git clone` installs minimal, but duplicates skill/agent metadata and introduces cross-repo sync drift.
- **Static curated data files inside `website/`**: Easier custom copy, but silently drifts from `.agents/` as skills evolve.
- **Next.js or Astro**: Adds SSR/wrapper overhead unnecessary for a static GitHub Pages showcase exported from Subframe React components.

## Consequences

- `website/` stays strictly synchronized with the `main` branch (26 skills, 6 subagents) at build time with zero manual catalog updates.
- GitHub Pages deployment requires a `/AEGIS/` Vite base path and SPA routing fallback.
- Cloning the repo for installation includes `website/` source files (no `node_modules` or build output committed).
