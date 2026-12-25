# AEGIS

A structured engineering framework for AI coding agents built on modular skills, specialized subagents, adaptive workflow lanes, and context-window hygiene.

## Core Building Blocks

**Skill**:
A reusable markdown procedure invoked by slash command that governs one engineering discipline without loading its full body until needed.
_Avoid_: Plugin, prompt template, macro

**Subagent**:
An isolated autonomous agent persona with a fresh context window, bounded skill roster, and explicit read or write tool permissions.
_Avoid_: Helper bot, worker thread, assistant

**Progressive Disclosure Index**:
The lightweight metadata catalog of all skills loaded at session start so full skill instructions are fetched only when invoked.
_Avoid_: Full prompt preload, static system dump

## Workflow & Context Model

**Adaptive Workflow Lane**:
One of three right-sized delivery paths—**Fast Lane**, **Standard Lane**, or **Full AEGIS Lane**—selected to match task scope and risk.
_Avoid_: Pipeline tier, process level, mode

**Smart Zone**:
The low-utilization region of a context window (below ~40% capacity) where an agent maintains high reasoning fidelity and instruction adherence.
_Avoid_: Safe zone, green zone

**Dumb Zone**:
The high-utilization region of a context window (above ~40% capacity) where accumulated conversation noise degrades reasoning quality and increases drift.
_Avoid_: Dump zone, overflow, context rot zone

**Goldfish Gate**:
A zero-context adversarial review of a specification or diff conducted by a fresh reviewer that sees only the artifact, glossary, and ADRs—never the authoring thread.
_Avoid_: Sanity check, self-review, rubber stamp

## Documentation & Showcase Site

**AEGIS Showcase Site**:
The six-route public web guide (`Overview`, `Workflows & Lanes`, `Skills & Agents`, `Subagent Detail`, `Beginner Guide`, and `Install`) representing the shipped `main` branch of AEGIS.
_Avoid_: Landing page, docs portal

**Evidence Label**:
An explicit tag on every chart distinguishing a **Measured Repo Metric** derived from repository artifacts from a **Conceptual Model** illustrating context or workflow dynamics.
_Avoid_: Benchmark badge, disclaimer
