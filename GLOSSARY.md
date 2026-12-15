# AEGIS

Autonomous Engineering Guidance & Intelligence System — a disciplined, spec-first workflow and local automation harness for AI-assisted software delivery.

## Language

### Work & Planning

**Spec**:
An approved design document describing requirements, boundaries, and verification criteria for a change.
_Avoid_: Linked plan, design doc, PRD

**Ticket**:
A single, self-contained unit of work derived from a Spec and tracked in a repository's configured backlog.
_Avoid_: Backlog item, task, card

**Ready Ticket**:
A Ticket that has passed triage, links to an approved Spec, and satisfies all preconditions for autonomous execution.
_Avoid_: Queued item, actionable issue

### Autonomous Harness

**Harness**:
The portable, repo-installed automation layer that dispatches Tickets through Execute, Quality, and Reflect stages without manual invocation of each step.
_Avoid_: Bot, daemon, scheduler

**Execute**:
The harness stage that claims a Ready Ticket in an isolated workspace, implements it via TDD, and opens a pull request for human merge.
_Avoid_: Builder, coder, worker

**Quality**:
The zero-context harness stage that reviews an Execute pull request for standards, security, and spec drift before human merge.
_Avoid_: Linter, checker, verifier

**Reflect**:
The harness stage that analyzes completed sessions and review outcomes to propose updates to steering rules, skills, or automated checks.
_Avoid_: Postmortem, learner, feedback loop

**Retry Budget**:
The maximum number of consecutive Execute-to-Quality remediation cycles permitted for a Ticket before the Harness halts.
_Avoid_: Max attempts, retry count

**Escalation**:
The terminal handoff state entered when a Ticket exhausts its Retry Budget or hits an unrecoverable failure, transferring ownership to a human with full run history.
_Avoid_: Failure state, dead-letter

**Run Record**:
The durable audit trail of a Ticket's lifecycle through the Harness, documenting every Execute attempt, Quality verdict, and Reflect output.
_Avoid_: Execution log, trace file

