---
name: grill-with-docs
description: >-
  Relentless interview session to stress-test and clarify a design or plan while creating GLOSSARY.md and ADRs inline. Use when the user invokes /grill-with-docs or wants to align on a complex technical design before coding.
---

Apply both the `grilling` skill (`.agents/skills/grilling/SKILL.md`) and `domain-modeling` skill (`.agents/skills/domain-modeling/SKILL.md`).

## Scope & Exit Contract

- **Allowed file writes**: Only `GLOSSARY.md` (or `GLOSSARY-MAP.md` / context glossaries) and `docs/adr/*.md`. Never modify or create application source code, tests, or config files during this session.
- **Completion step**: When the design tree frontier is empty:
  1. Ensure all resolved terms are recorded in `GLOSSARY.md` and any qualifying decisions are written to `docs/adr/`.
  2. Present a concise summary of the concepts and decisions agreed upon, linking to the updated/created doc files.
  3. **Stop and end your turn.** Ask the user what they want to do next (for example, `/to-spec`, `/to-tickets`, or `/implement`), and wait for their reply. Never start implementing or automatically proceed into another workflow without the user's explicit instruction in a follow-up turn.
