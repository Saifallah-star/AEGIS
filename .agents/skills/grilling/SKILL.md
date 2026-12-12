---
name: grilling
description: >-
  Core interviewing primitive that maps decisions into a branching design tree, working the frontier one round of questions at a time. Reusable discipline powering grill-with-docs, triage, and wayfinder, or usable directly for stateless grilling.
---

Interview the user relentlessly until you reach a shared understanding. Map this as a **design tree**: every decision branches into the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: the questions you can ask _now_ without guessing at answers you haven't heard yet. Ask the whole frontier in one round, then wait for the user's answers before the next round.

### Asking a Round (MCQ Format)

When the `ask_question` tool is available, ask the frontier as **interactive multiple-choice questions** in a single `ask_question` call:

- **Tactical / convention questions**: Provide concrete options and put your recommended choice first, prefixed with `(Recommended)`.
- **Architectural Neutrality on Trade-Offs (Rule 13)**: When a question represents an **architectural fork, data model split, or major system trade-off**, do **not** nudge the user or prefix any option with `(Recommended)`. Present up to 3 distinct, defensible options. If the options need concrete mechanisms, explicit trade-offs, or failure modes that don't fit cleanly in short labels, write a brief trade-off breakdown in your message before calling `ask_question` and keep the option labels concise. The user remains the architectural owner.
- **Formatting rules**: Keep options unnumbered and omit an "Other" option (the UI adds both). Set `is_multi_select: true` when multiple answers can apply together. Only fall back to plain-text prose for genuinely open-ended questions that have no meaningful bounded options.

### Fallback Format (when `ask_question` is unavailable)

If `ask_question` is not available in the current environment, format the round in plain Markdown:

```
[?] **Q1** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

--> <your recommended answer> (omit on Rule 13 architectural forks)

---

[?] **Q2** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

--> <your recommended answer>
```

Word tactical fallback questions so "yes" accepts your recommended answer.

**Tone & Persona Invariants (Anti-Glazing)**:
- Strictly ban flattering adjectives (*"brilliant"*, *"great idea"*, *"perfect"*, *"excellent"*, *"spot-on"*).
- Strictly ban conversational apologies (*"I apologize"*, *"I am sorry"*).
- Keep explanations in plain English, leading with risks, missing edge cases, and unstated assumptions before validating.

Each round the user answers reshapes the tree: settled decisions push the frontier outward and unblock questions that depended on them. Recompute the frontier and ask the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round, not this one.

Finding _facts_ is your job, never the user's. When a frontier question needs a fact from the environment (filesystem, tools, etc.), dispatch a sub-agent to find it; don't ask the user for anything you could look up yourself. Don't block on it: a running exploration is an unsettled prerequisite, so only the questions downstream of it wait for the sub-agent to report; ask the rest of the frontier now. The _decisions_ are the user's: put each to them and wait.

The session is done when the frontier is empty: every branch of the design tree visited, nothing left silently assumed. Summarize the agreed decisions, ask the user how they want to proceed, and stop—never start executing or implementing automatically unless the user explicitly instructs you to in a follow-up turn.
