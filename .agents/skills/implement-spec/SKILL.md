---
name: implement-spec
description: >-
  Execute an entire spec on an integration branch by coordinating implementer subagents across a ticket task graph, concluding with review. Use when the user invokes /implement-spec or requests implementing an entire multi-ticket spec.
---

You have been provided a spec. This spec should have tickets associated with it, describing how to implement the spec.

The issue tracker should have been provided to you. If not, tell the user to run `/aegis-setup`.

The goal is the entire spec implemented on a single **integration branch**, with every ticket resolved the way the issue tracker closes work.

The tickets are not a list of steps. They are a **task graph** with blocking relationships between them. This means there is always a **frontier** of tickets which are ready to be grabbed.

Communication to and from subagents should be sparse. Communicate primarily through **context pointers**: to the spec, tickets, research notes, and previous commits. Don't duplicate information already available via pointers.

**Implementer subagents** should be run in parallel where possible for maximum concurrency.

## Steps

1. Read the spec and tickets to understand the task graph and identify the initial unblocked frontier.

2. (optional) Use the read-only **`researcher`** subagent (`invoke_subagent` with `TypeName: 'researcher'`, `Workspace: 'inherit'`) to conduct any exploration required by the tickets — relevant codebase files, call graphs, or external documentation. Because `researcher` is strictly read-only, the **coordinator** saves its returned findings into a shared notes file (e.g., `.scratch/<feature>/research.md` or the conversation's scratch directory) so downstream `implementer` subagents can read it via a context pointer without repeating exploration.

3. Create the integration branch. If the issue tracker closes work through PRs, or the user asks for one, open a draft PR after the first merge in step 5 (a branch with no commits ahead of main can't open one), marked as closing the spec and tickets.

4. Dispatch **implementer subagents** across the ready **frontier**:
   - **Preferred (Native Antigravity Isolation)**: Launch each `implementer` with `invoke_subagent(TypeName='implementer', Workspace='share', ...)` so Antigravity provides an isolated working copy without manual git worktree plumbing. For large multi-stage DAGs (3+ concurrent tickets), consider orchestrating the frontier with `run_workflow` (`parallel()` + `phase()`).
   - **Fallback (Manual Git Worktree)**: If isolated workspace sharing is unavailable, create a dedicated git worktree and branch per ticket based on the integration branch.
   - Each `implementer` subagent:
     - verifies its workspace is based on the latest integration branch tip before starting;
     - consults and applies the `tdd` skill (`.agents/skills/tdd/SKILL.md`) and `codebase-design` skill (`.agents/skills/codebase-design/SKILL.md`) to build the ticket;
     - runs targeted tests and returns a concise structured handoff.

5. Once an **implementer subagent** completes, integrate its commits onto the integration branch (and verify the integration branch tests stay green).

6. Recompute the **frontier** of unblocked tickets and launch the next wave of `implementer` subagents until all tickets in the DAG are complete.

7. Once all tickets are merged to the integration branch, run the `code-review` skill (`.agents/skills/code-review/SKILL.md`, which includes `security-audit`) against the base branch. Fix any `[BLOCKER]` or `[MAJOR]` findings using a single `implementer` subagent, then re-verify.

8. If a draft PR exists, update its body using `/pr` (`.agents/skills/pr/SKILL.md`) and mark it ready for review. Otherwise, resolve each ticket the way the issue tracker closes work and report the integration branch.

9. Clean up any temporary subagents (`manage_subagents`) or manual git worktrees.
