# Contributing to AEGIS

<table>
  <tr>
    <td width="180" align="center" valign="middle">
      <img src="docs/identity/AEGIS_welcome.png" alt="AEGIS Mascot Welcoming Contributors" width="160">
    </td>
    <td valign="middle">
      <p>Thank you for contributing to <strong>AEGIS</strong>! This repository curates, tests, and documents <strong>AI Agent Skills, Autonomous Subagents, and Disciplined Engineering Workflows</strong> for <strong>Google Antigravity (<code>agy</code>) and the Gemini CLI</strong>.</p>
    </td>
  </tr>
</table>

---

## Guiding Principles

1. **Progressive Disclosure**: Skills must be lightweight at index time (`name` and `description` in YAML frontmatter), revealing deeper checklists, schemas, and templates only upon activation.
2. **Deep Modules with Narrow Seams**: Encapsulate internal complexity behind clean interfaces (`codebase-design`).
3. **Adaptive Lifecycle Boundaries**: Match workflow rigor to blast radius (Fast, Standard, or Full AEGIS Lane; see [docs/WORKFLOW.md](docs/WORKFLOW.md)).
4. **Honest, Reproducible Verification**: Never claim unverified test results or speculative bug fixes. Every fix must be proven with automated tests or reproduction runs.

---

## Contribution Areas

### 1. Adding or Refining a Skill (`.agents/skills/<skill-name>/`)
- Every skill directory must contain a valid `SKILL.md` with:
  ```yaml
  ---
  name: <skill-name>
  description: >-
    Action-oriented 3rd-person description of what the skill does and when to activate it.
  ---
  ```
- Store detailed guides, templates, or scripts in co-located files within the skill directory (e.g., `mocking.md`, `tests.md`, `scripts/`).
- Document newly added or renamed skills in [README.md](README.md), [docs/WORKFLOW.md](docs/WORKFLOW.md), and [illustration.md](illustration.md).

### 2. Enhancing Subagent Definitions (`.agents/agents/<agent-name>/`)
- Subagents live in `.agents/agents/<name>/agent.md` with valid YAML frontmatter (`name`, `description`, `tools`, `subagent: true`, `model`, `skills`).
- Always use native Antigravity CLI tool names (`read_file`, `write_file`, `edit_file`, `run_command`, `search_web`, `invoke_subagent`) — never legacy IDE tool names (`view_file`, `write_to_file`, `replace_file_content`, `grep_search`, `read_url_content`).
- Each agent must specify:
  - **Role & When to Use**: Concrete boundaries preventing duplicate investigations or tool misuse.
  - **Lifecycle / ASCII Flow**: Step-by-step procedure the subagent follows.
  - **Explicit Boundaries**: Exact write-path restrictions and prohibited actions.
  - **Required Output Schema**: Standardized handoff format.

### 3. Specifications & Issue Tracking
- Complex features or skills start with `/grill-with-docs` and `/to-spec`, saving specs to `docs/designs/<feature-slug>.md` (or `.scratch/<feature-slug>/spec.md`).
- Run `/aegis-setup` to configure GitHub, GitLab, or local `.scratch/` issue tracking.

---

## Automated Quality Validation & Git Hooks

<table>
  <tr>
    <td valign="middle">
      <p>Every commit is guarded by automated quality validation to ensure frontmatter schemas, progressive-disclosure budgets, native tool names, and markdown link/anchor integrity stay intact.</p>
    </td>
    <td width="150" align="center" valign="middle">
      <img src="docs/identity/AEGIS_guard.png" alt="AEGIS Mascot Guarding Quality Gates" width="130">
    </td>
  </tr>
</table>

### 1. Automatic Verification on `git commit`
The pre-commit hook runs `python3 scripts/validate_skills.py` at commit time:
- Verifies YAML frontmatter, progressive disclosure token weight, and relative file links.
- Flags legacy IDE tool names, deprecated/removed skill references, broken internal markdown anchors, and orphan skills.

### 2. Manual Commands & Tests
```bash
# Validate all skills, subagents, and core docs (fail on warnings too with --strict)
python3 scripts/validate_skills.py --strict

# Run unit tests verifying the validator tool
python3 -m unittest discover -s tests -v

# Re-install git hook on a fresh clone
./scripts/install_hooks.sh
```

---

## Definition of Done (DoD)

- [ ] Acceptance criteria in the ticket or specification are fully met.
- [ ] `python3 scripts/validate_skills.py --strict` passes with 0 errors and 0 warnings.
- [ ] `python3 -m unittest discover -s tests -v` passes cleanly.
- [ ] [AGENTS.md](AGENTS.md), [README.md](README.md), [docs/WORKFLOW.md](docs/WORKFLOW.md), and [illustration.md](illustration.md) are updated if skills or agents changed.
- [ ] Diff reviewed with 0 unaddressed `[BLOCKER]` or `[MAJOR]` findings (including `security-audit`).
- [ ] PR description follows `/pr` format (visuals, verification proof, and blast radius).

<p align="center">
  <img src="docs/identity/Full_AEGIS.png" alt="AEGIS Mascot" width="110">
</p>
