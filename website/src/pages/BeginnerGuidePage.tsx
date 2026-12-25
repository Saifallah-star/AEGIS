import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Route,
  ShieldCheck,
  Users,
} from "lucide-react";
import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";
import { catalog, lanes } from "../lib/catalog";
import { useClipboard } from "../lib/useClipboard";

const GUIDE_SECTIONS = [
  { id: "mental-model", number: "01", label: "Mental Model" },
  { id: "walkthroughs", number: "02", label: "Walkthroughs" },
  { id: "picker", number: "03", label: "Lane Picker" },
];

type TaskScope = "Small" | "Medium" | "Large";
type TaskClarity = "Clear" | "Ambiguous";
type TaskRisk = "Low" | "High";
type LaneId = "fast-lane" | "standard-lane" | "full-aegis-lane";

interface LaneRecommendation {
  id: LaneId;
  name: "Fast Lane" | "Standard Lane" | "Full AEGIS Lane";
  accent: string;
  badgeClasses: string;
  commands: string[];
  rationale: string;
  starterPrompt: string;
}

export function recommendLane(
  scope: TaskScope,
  clarity: TaskClarity,
  risk: TaskRisk
): LaneRecommendation {
  if (scope === "Large" || (scope === "Medium" && risk === "High")) {
    const trigger =
      scope === "Large"
        ? "Large multi-module or epic scope carries too much context for a single thread."
        : "Medium scope paired with High risk needs full dependency slicing and post-merge verification.";

    const clarityNote =
      clarity === "Ambiguous"
        ? " Start with /wayfinder to map open unknowns before grilling requirements."
        : " Confirm key boundaries with /wayfinder (optional) before locking the spec.";

    return {
      id: "full-aegis-lane",
      name: "Full AEGIS Lane",
      accent: "#60A5FA",
      badgeClasses: "border-[#60A5FA] bg-[#172538] text-[#60A5FA]",
      commands: [
        "/wayfinder",
        "/grill-with-docs",
        "/to-spec",
        "/spec-review",
        "/to-tickets",
        "/implement-spec",
        "/code-review",
        "/pr",
        "/drift-audit",
      ],
      rationale: `${trigger}${clarityNote} Splitting work into dependency-ordered tickets keeps every Subagent inside the Smart Zone while Goldfish Gates catch drift early.`,
      starterPrompt: [
        "Run the Full AEGIS Lane for this initiative:",
        `Scope: ${scope} | Clarity: ${clarity} | Risk: ${risk}`,
        "",
        "1. /wayfinder — map open decisions if the work spans multiple sessions.",
        "2. /grill-with-docs — settle trade-offs and update GLOSSARY.md and ADRs.",
        "3. /to-spec and /spec-review — write the spec and pass the Goldfish Gate.",
        "4. /to-tickets — decompose into vertical-slice tickets with dependencies.",
        "5. /implement-spec — build unblocked tickets with TDD in fresh Subagents.",
        "6. /code-review — run two-axis Standards/Security and Spec/AST Drift checks.",
        "7. /pr — summarize verification proof and blast radius.",
        "8. /drift-audit — verify shipped code against the spec and ADRs after merge.",
      ].join("\n"),
    };
  }

  if (scope === "Small" && clarity === "Clear" && risk === "Low") {
    return {
      id: "fast-lane",
      name: "Fast Lane",
      accent: "#1F9D8B",
      badgeClasses: "border-[#1F9D8B] bg-[#133834] text-[#1F9D8B]",
      commands: ["/diagnosing-bugs", "/code-review", "/pr"],
      rationale:
        "Small scope, Clear requirements, and Low risk mean you can skip upfront spec overhead. Reproduce the issue or write a failing test first, run a two-axis Goldfish Gate review before merge, and open a concise PR.",
      starterPrompt: [
        "Run the Fast Lane for this task:",
        `Scope: ${scope} | Clarity: ${clarity} | Risk: ${risk}`,
        "",
        "1. /diagnosing-bugs (or /tdd for a small change) — reproduce first, then apply the smallest fix.",
        "2. /code-review — run zero-context Standards/Security and Spec/AST Drift review.",
        "3. /pr — open the PR with test commands, results, and blast-radius notes.",
        "",
        "Task: <describe the bug or 1-2 file change>",
      ].join("\n"),
    };
  }

  const reasons: string[] = [];
  if (clarity === "Ambiguous") {
    reasons.push("Ambiguous requirements need dialectic grilling before coding");
  }
  if (risk === "High") {
    reasons.push("High risk warrants a Goldfish Gate spec audit before building");
  }
  if (scope === "Medium") {
    reasons.push("Medium scope (1–3 tickets) benefits from a lightweight living spec");
  }

  return {
    id: "standard-lane",
    name: "Standard Lane",
    accent: "#D4A037",
    badgeClasses: "border-[#D4A037] bg-[#3B2E12] text-[#D4A037]",
    commands: [
      "/grill-with-docs",
      "/to-spec",
      "/spec-review",
      "/implement",
      "/code-review",
      "/pr",
    ],
    rationale: `${reasons.join("; ")}. Standard Lane right-sizes the process—settling decisions, passing a cold Goldfish Gate spec check, building with TDD, and reviewing the final diff without full epic overhead.`,
    starterPrompt: [
      "Run the Standard Lane for this feature:",
      `Scope: ${scope} | Clarity: ${clarity} | Risk: ${risk}`,
      "",
      "1. /grill-with-docs — clarify open questions and update GLOSSARY.md / ADRs.",
      "2. /to-spec — write a crisp specification with seams and acceptance criteria.",
      "3. /spec-review — pass the zero-context Goldfish Gate (EGM or native reviewer).",
      "4. /implement — build across agreed seams with red-green-refactor TDD.",
      "5. /code-review — run two-axis Standards/Security and Spec/AST Drift review.",
      "6. /pr — summarize verification proof and blast radius.",
      "",
      "Feature: <describe the scoped feature>",
    ].join("\n"),
  };
}

interface WalkthroughStep {
  key: string;
  stepNumber: string;
  commands: string[];
  title: string;
  subagentId: string;
  subagentLabel: string;
  goldfishGate?: boolean;
  prompt: string;
  outcome: string;
}

const WALKTHROUGHS: Array<{
  id: "fast-lane" | "standard-lane";
  title: string;
  laneName: string;
  accent: string;
  summary: string;
  steps: WalkthroughStep[];
}> = [
  {
    id: "fast-lane",
    title: "Small Bug Fix",
    laneName: "Fast Lane",
    accent: "#1F9D8B",
    summary:
      "When a 1–2 file bug has clear reproduction steps and low blast radius, move straight from diagnosis to zero-context review and PR.",
    steps: [
      {
        key: "bug-1",
        stepNumber: "01",
        commands: ["/diagnosing-bugs"],
        title: "Isolate Root Cause",
        subagentId: "debugger",
        subagentLabel: "debugger",
        prompt:
          "/diagnosing-bugs Empty search queries throw a TypeError in the filter helper. Write a failing reproduction test, isolate the root cause, and apply the smallest fix.",
        outcome:
          "Failing regression test turns green, root cause is documented, and the diff touches only the target module and its test.",
      },
      {
        key: "bug-2",
        stepNumber: "02",
        commands: ["/code-review"],
        title: "Two-Axis Code Review",
        subagentId: "reviewer",
        subagentLabel: "reviewer",
        goldfishGate: true,
        prompt:
          "/code-review Review the current diff on both axes (Standards & Security plus Spec & AST Drift) with zero authoring context.",
        outcome:
          "Fresh reviewer writes a report under docs/reviews/ with verdict APPROVE and zero Critical or High findings.",
      },
      {
        key: "bug-3",
        stepNumber: "03",
        commands: ["/pr"],
        title: "Visual Blast-Radius PR",
        subagentId: "implementer",
        subagentLabel: "implementer",
        prompt:
          "/pr Draft the PR description with the root cause, verification command results, and a one-way vs. two-way door risk call.",
        outcome:
          "Reviewers get a concise PR body containing exact test pass counts, changed files, and rollback clarity.",
      },
    ],
  },
  {
    id: "standard-lane",
    title: "Scoped Feature",
    laneName: "Standard Lane",
    accent: "#D4A037",
    summary:
      "When building a 1–3 ticket feature, settle terms and spec decisions first, clear the Goldfish Gate cold, then implement with TDD.",
    steps: [
      {
        key: "feat-1",
        stepNumber: "01",
        commands: ["/grill-with-docs"],
        title: "Settle Design & Vocabulary",
        subagentId: "architect",
        subagentLabel: "architect",
        prompt:
          "/grill-with-docs Add a keyboard-accessible command filter to the catalog page. Grill me on edge cases and update GLOSSARY.md or ADRs inline.",
        outcome:
          "Open design decisions are resolved one round at a time, and shared terms are captured in GLOSSARY.md.",
      },
      {
        key: "feat-2",
        stepNumber: "02",
        commands: ["/to-spec", "/spec-review"],
        title: "Write Spec & Clear Goldfish Gate",
        subagentId: "reviewer",
        subagentLabel: "architect -> reviewer",
        goldfishGate: true,
        prompt:
          "/to-spec Write docs/designs/catalog-filter.md from our settled decisions, then run /spec-review as a Goldfish Gate with zero authoring context.",
        outcome:
          "Living spec passes cold audit (Google EGM when installed, or native reviewer fallback) with zero [BLOCKER] and zero [MAJOR] findings.",
      },
      {
        key: "feat-3",
        stepNumber: "03",
        commands: ["/implement"],
        title: "Red–Green–Refactor Build",
        subagentId: "implementer",
        subagentLabel: "implementer",
        prompt:
          "/implement Build docs/designs/catalog-filter.md using TDD across the agreed public seams and verify all targeted tests pass.",
        outcome:
          "Behavioral tests fail first, pass with the smallest coherent code, and all acceptance criteria are verified.",
      },
      {
        key: "feat-4",
        stepNumber: "04",
        commands: ["/code-review"],
        title: "Two-Axis Code Review",
        subagentId: "reviewer",
        subagentLabel: "reviewer",
        goldfishGate: true,
        prompt:
          "/code-review Audit the implementation diff against docs/designs/catalog-filter.md, repository standards, and security checks.",
        outcome:
          "Independent zero-context review confirms spec alignment and code quality with verdict APPROVE.",
      },
      {
        key: "feat-5",
        stepNumber: "05",
        commands: ["/pr"],
        title: "Open Structured PR",
        subagentId: "implementer",
        subagentLabel: "implementer",
        prompt:
          "/pr Create the PR body linking docs/designs/catalog-filter.md, test results, and a concise blast-radius summary.",
        outcome:
          "Merge-ready pull request with complete test evidence, spec traceability, and clear risk notes.",
      },
    ],
  },
];

const SCOPE_OPTIONS: Array<{ value: TaskScope; detail: string }> = [
  { value: "Small", detail: "1–2 files" },
  { value: "Medium", detail: "Feature / 1–3 tickets" },
  { value: "Large", detail: "Multi-module / epic" },
];

const CLARITY_OPTIONS: Array<{ value: TaskClarity; detail: string }> = [
  { value: "Clear", detail: "Requirements settled" },
  { value: "Ambiguous", detail: "Open questions remain" },
];

const RISK_OPTIONS: Array<{ value: TaskRisk; detail: string }> = [
  { value: "Low", detail: "Easy rollback" },
  { value: "High", detail: "Cross-cutting or critical" },
];

export function BeginnerGuideContent({ embedded = false }: { embedded?: boolean }) {
  const { copiedKey, fallbackKey, copy } = useClipboard(2000);
  const promptRefs = useRef<Record<string, HTMLPreElement | null>>({});
  const pickerPromptRef = useRef<HTMLPreElement | null>(null);

  const [scope, setScope] = useState<TaskScope>("Small");
  const [clarity, setClarity] = useState<TaskClarity>("Clear");
  const [risk, setRisk] = useState<TaskRisk>("Low");

  const recommendation = recommendLane(scope, clarity, risk);
  const pickerCopied = copiedKey === "picker-prompt";
  const pickerFallback = fallbackKey === "picker-prompt";
  const p = embedded ? "home-" : "";
  const HeadingTag = embedded ? "h2" : "h1";

  return (
    <>
      {/* Page Intro Banner */}
      <header className="border-b border-[#3B4656]/70 bg-[#0D1017]/65 px-6 py-12 backdrop-blur-md md:px-14 md:py-16">
        <p className="hud-label text-[#D4A037]">First 10 Minutes</p>
        <div className="mt-2 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <HeadingTag className="font-display text-3xl font-bold tracking-tight text-[#F2F1EE] md:text-4xl">
              Beginner Guide
            </HeadingTag>
            <p className="mt-3 max-w-[700px] text-base leading-relaxed text-[#94A3B8]">
              Never used a Skill before? Learn how AEGIS combines{" "}
              <span className="text-[#F2F1EE]">{catalog.totals.skillCount} Skills</span>,{" "}
              <span className="text-[#F2F1EE]">{catalog.totals.subagentCount} Subagents</span>
              , and{" "}
              <span className="text-[#F2F1EE]">{lanes.length} Adaptive Workflow Lanes</span>{" "}
              to keep coding agents accurate without overwhelming a single chat window.
            </p>
          </div>
          {embedded && (
            <Link to="/guide" className="hud-label shrink-0 text-[#D4A037] hover:underline">
              Open full guide →
            </Link>
          )}
        </div>
      </header>

      {/* 01 / Mental Model */}
      <section id={`${p}mental-model`} aria-labelledby={`${p}mental-model-heading`}>
        {!embedded && (
          <SectionEyebrow
            number="01"
            title="Mental Model"
            meta="Skill vs. Subagent vs. Adaptive Workflow Lane"
          />
        )}
        <h2 id={`${p}mental-model-heading`} className="sr-only">
          Mental Model
        </h2>

        <div className="grid w-full grid-cols-1 gap-px bg-[#3B4656] md:grid-cols-3">
          {/* Skill Card */}
          <article className="tactile-card flex flex-col gap-5 bg-[#161C27]/78 p-7 backdrop-blur-md hover:bg-[#1E2634]/88 md:p-9">
            <div className="flex items-center justify-between gap-2">
              <span className="hud-label inline-flex items-center gap-2 text-[#1F9D8B]">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                The Playbook
              </span>
              <span className="font-mono-code text-xs text-[#94A3B8]">
                {catalog.totals.skillCount} shipped
              </span>
            </div>
            <div>
              <h3 className="font-display text-2xl font-bold text-[#F2F1EE]">Skill</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
                A reusable markdown procedure invoked by slash command that governs one
                engineering discipline without loading its full body until needed.
              </p>
            </div>
            <div className="mt-auto border-t border-[#3B4656] pt-4 text-xs text-[#94A3B8]">
              <p className="hud-label text-[10px] text-[#F2F1EE]">Everyday Analogy</p>
              <p className="mt-1 leading-relaxed">
                A laminated checklist kept in a binder until a specific job calls for it.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {["/tdd", "/code-review", "/pr"].map((cmd) => (
                  <span
                    key={cmd}
                    className="font-mono-code border border-[#3B4656] bg-[#121316] px-2 py-0.5 text-[11px] text-[#1F9D8B]"
                  >
                    {cmd}
                  </span>
                ))}
              </div>
            </div>
          </article>

          {/* Subagent Card */}
          <article className="tactile-card flex flex-col gap-5 bg-[#161C27]/78 p-7 backdrop-blur-md hover:bg-[#1E2634]/88 md:p-9">
            <div className="flex items-center justify-between gap-2">
              <span className="hud-label inline-flex items-center gap-2 text-[#D4A037]">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                The Specialist
              </span>
              <span className="font-mono-code text-xs text-[#94A3B8]">
                {catalog.totals.subagentCount} shipped
              </span>
            </div>
            <div>
              <h3 className="font-display text-2xl font-bold text-[#F2F1EE]">
                Subagent
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
                An isolated autonomous agent persona with a fresh context window, bounded
                skill roster, and explicit read or write tool permissions.
              </p>
            </div>
            <div className="mt-auto border-t border-[#3B4656] pt-4 text-xs text-[#94A3B8]">
              <p className="hud-label text-[10px] text-[#F2F1EE]">Everyday Analogy</p>
              <p className="mt-1 leading-relaxed">
                Calling in a specialist with a clean desk instead of crowding every task
                onto one messy whiteboard.
              </p>
              <Link
                to="/catalog?tab=agents"
                className="hud-label mt-3 inline-flex items-center gap-1.5 text-[10px] text-[#D4A037] hover:underline"
              >
                Inspect Subagents <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>
          </article>

          {/* Adaptive Workflow Lane Card */}
          <article className="tactile-card flex flex-col gap-5 bg-[#161C27]/78 p-7 backdrop-blur-md hover:bg-[#1E2634]/88 md:p-9">
            <div className="flex items-center justify-between gap-2">
              <span className="hud-label inline-flex items-center gap-2 text-[#60A5FA]">
                <Route className="h-3.5 w-3.5" aria-hidden="true" />
                The Route
              </span>
              <span className="font-mono-code text-xs text-[#94A3B8]">
                {lanes.length} lanes
              </span>
            </div>
            <div>
              <h3 className="font-display text-2xl font-bold text-[#F2F1EE]">
                Adaptive Workflow Lane
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
                One of three right-sized delivery paths—Fast Lane, Standard Lane, or Full
                AEGIS Lane—selected to match task scope and risk.
              </p>
            </div>
            <div className="mt-auto border-t border-[#3B4656] pt-4 text-xs text-[#94A3B8]">
              <p className="hud-label text-[10px] text-[#F2F1EE]">Everyday Analogy</p>
              <p className="mt-1 leading-relaxed">
                Choosing a bike path for a quick errand, city streets for a feature, or a
                mapped expedition for an epic.
              </p>
              <Link
                to="/workflows"
                className="hud-label mt-3 inline-flex items-center gap-1.5 text-[10px] text-[#60A5FA] hover:underline"
              >
                Explore Lanes <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>
          </article>
        </div>

        {/* Supporting glossary concepts */}
        <div className="grid w-full grid-cols-1 gap-px border-t border-[#3B4656] bg-[#3B4656] md:grid-cols-2">
          <div className="bg-[#121316] px-6 py-5 md:px-10">
            <p className="hud-label text-[#1F9D8B]">Progressive Disclosure Index</p>
            <p className="mt-1.5 text-sm leading-relaxed text-[#94A3B8]">
              At session start, the agent reads only a lightweight metadata catalog (~
              {catalog.totals.indexTokenTotal.toLocaleString()} tokens) instead of loading
              all full Skill bodies (~
              {catalog.totals.fullBodyTokenTotal.toLocaleString()} tokens). Full
              instructions load only when you invoke a slash command.
            </p>
          </div>
          <div className="bg-[#121316] px-6 py-5 md:px-10">
            <p className="hud-label text-[#D4A037]">Smart Zone &amp; Goldfish Gate</p>
            <p className="mt-1.5 text-sm leading-relaxed text-[#94A3B8]">
              Below ~40% context utilization (the <span className="text-[#F2F1EE]">Smart Zone</span>),
              reasoning stays sharp; past it (the <span className="text-[#E06C75]">Dumb Zone</span>),
              noise degrades fidelity. A <span className="text-[#F2F1EE]">Goldfish Gate</span>{" "}
              dispatches a fresh zero-context reviewer so confirmation bias never sneaks
              past review.
            </p>
          </div>
        </div>
      </section>

      {/* 02 / Walkthroughs */}
      <section id={`${p}walkthroughs`} aria-labelledby={`${p}walkthroughs-heading`}>
        {!embedded && (
          <SectionEyebrow
            number="02"
            title="Walkthroughs"
            meta="Two concrete sessions · Copyable prompts"
          />
        )}
        <h2 id={`${p}walkthroughs-heading`} className="sr-only">
          Walkthroughs
        </h2>

        <div className="grid w-full grid-cols-1 gap-px bg-[#3B4656] xl:grid-cols-2">
          {WALKTHROUGHS.map((walkthrough) => (
            <article
              key={walkthrough.id}
              data-testid={`walkthrough-${walkthrough.id}`}
              className="flex flex-col bg-[#121316]"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#3B4656] bg-[#1A212B] p-6">
                <div>
                  <span
                    className="hud-label"
                    style={{ color: walkthrough.accent }}
                  >
                    {walkthrough.laneName}
                  </span>
                  <h3 className="font-display mt-1 text-2xl font-bold text-[#F2F1EE]">
                    {walkthrough.title}
                  </h3>
                  <p className="mt-1.5 max-w-[520px] text-sm leading-relaxed text-[#94A3B8]">
                    {walkthrough.summary}
                  </p>
                </div>
                <Link
                  to={`/workflows?lane=${walkthrough.id}`}
                  className="hud-label inline-flex shrink-0 items-center gap-1.5 border border-[#3B4656] bg-[#121316] px-3 py-2 text-[10px] text-[#F2F1EE] transition-colors hover:border-[#D4A037]"
                >
                  View {walkthrough.laneName}
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>

              <ol className="divide-y divide-[#3B4656]">
                {walkthrough.steps.map((step) => {
                  const isCopied = copiedKey === step.key;
                  const isFallback = fallbackKey === step.key;
                  return (
                    <li key={step.key} className="flex flex-col gap-3 p-6">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono-code text-xs font-semibold text-[#94A3B8]">
                            {step.stepNumber}
                          </span>
                          <span className="font-display text-base font-bold text-[#F2F1EE]">
                            {step.title}
                          </span>
                          {step.commands.map((cmd) => (
                            <span
                              key={cmd}
                              className="font-mono-code border border-[#3B4656] bg-[#1A212B] px-2 py-0.5 text-[11px]"
                              style={{ color: walkthrough.accent }}
                            >
                              {cmd}
                            </span>
                          ))}
                          {step.goldfishGate && (
                            <span className="hud-label inline-flex items-center gap-1 border border-[#D4A037] bg-[#3B2E12] px-2 py-0.5 text-[9px] text-[#D4A037]">
                              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                              Goldfish Gate
                            </span>
                          )}
                        </div>
                        <Link
                          to={`/agents/${step.subagentId}`}
                          className="hud-label text-[10px] text-[#94A3B8] hover:text-[#F2F1EE]"
                        >
                          {step.subagentLabel}
                        </Link>
                      </div>

                      <div className="border border-[#3B4656] bg-[#1A212B]">
                        <div className="flex items-center justify-between gap-2 border-b border-[#3B4656] px-3 py-1.5">
                          <span className="hud-label text-[9px] text-[#94A3B8]">
                            Prompt
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copy(step.prompt, step.key, promptRefs.current[step.key])
                            }
                            className="hud-label inline-flex items-center gap-1.5 border border-[#3B4656] bg-[#2B3440] px-2 py-0.5 text-[9px] text-[#F2F1EE] transition-colors hover:border-[#D4A037]"
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3 w-3 text-[#1F9D8B]" aria-hidden="true" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" aria-hidden="true" />
                                Copy prompt
                              </>
                            )}
                          </button>
                        </div>
                        <pre
                          ref={(el) => {
                            promptRefs.current[step.key] = el;
                          }}
                          className="font-mono-code overflow-x-auto whitespace-pre-wrap px-3 py-2.5 text-xs leading-relaxed text-[#F2F1EE]"
                        >
                          {step.prompt}
                        </pre>
                        {isFallback && (
                          <p className="hud-label border-t border-[#3B4656] bg-[#2B3440] px-3 py-1.5 text-[9px] text-[#D4A037]">
                            Press Ctrl/Cmd+C to copy
                          </p>
                        )}
                      </div>

                      <p className="text-xs leading-relaxed text-[#94A3B8]">
                        <span className="hud-label mr-2 text-[9px] text-[#1F9D8B]">
                          Expected outcome
                        </span>
                        {step.outcome}
                      </p>
                    </li>
                  );
                })}
              </ol>
            </article>
          ))}
        </div>
      </section>

      {/* 03 / Lane & Prompt Picker */}
      <section id={`${p}picker`} aria-labelledby={`${p}picker-heading`}>
        {!embedded && (
          <SectionEyebrow
            number="03"
            title="Lane & Prompt Picker"
            meta="Deterministic selector · Starter prompt"
          />
        )}
        <h2 id={`${p}picker-heading`} className="sr-only">
          Lane &amp; Prompt Picker
        </h2>

        <div className="grid w-full grid-cols-1 gap-px bg-[#3B4656] lg:grid-cols-12">
          {/* Controls */}
          <div className="flex flex-col gap-7 bg-[#1A212B] p-7 md:p-10 lg:col-span-5">
            <div>
              <h3 className="font-display text-xl font-bold text-[#F2F1EE]">
                Match your task to the right lane
              </h3>
              <p className="mt-1 text-sm text-[#94A3B8]">
                Select Scope, Clarity, and Risk to get the recommended Adaptive Workflow
                Lane and a ready-to-paste starter prompt.
              </p>
            </div>

            {/* Scope Group */}
            <fieldset className="flex flex-col gap-2.5">
              <legend className="hud-label mb-1 text-[#94A3B8]">Scope</legend>
              <div className="grid grid-cols-1 gap-px bg-[#3B4656] sm:grid-cols-3">
                {SCOPE_OPTIONS.map((option) => {
                  const selected = scope === option.value;
                  return (
                    <label
                      key={option.value}
                      className={`relative flex cursor-pointer flex-col gap-0.5 p-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[-2px] has-[:focus-visible]:outline-[#D4A037] ${
                        selected
                          ? "bg-[#F2F1EE] text-[#0B0B0C]"
                          : "bg-[#121316] text-[#F2F1EE] hover:bg-[#2B3440]"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`${p}picker-scope`}
                        value={option.value}
                        checked={selected}
                        onChange={() => setScope(option.value)}
                        className="sr-only"
                      />
                      <span className="font-display text-sm font-bold">
                        {option.value}
                      </span>
                      <span
                        className={`text-[11px] ${
                          selected ? "text-[#3B4656]" : "text-[#94A3B8]"
                        }`}
                      >
                        {option.detail}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* Clarity Group */}
            <fieldset className="flex flex-col gap-2.5">
              <legend className="hud-label mb-1 text-[#94A3B8]">Clarity</legend>
              <div className="grid grid-cols-2 gap-px bg-[#3B4656]">
                {CLARITY_OPTIONS.map((option) => {
                  const selected = clarity === option.value;
                  return (
                    <label
                      key={option.value}
                      className={`relative flex cursor-pointer flex-col gap-0.5 p-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[-2px] has-[:focus-visible]:outline-[#D4A037] ${
                        selected
                          ? "bg-[#F2F1EE] text-[#0B0B0C]"
                          : "bg-[#121316] text-[#F2F1EE] hover:bg-[#2B3440]"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`${p}picker-clarity`}
                        value={option.value}
                        checked={selected}
                        onChange={() => setClarity(option.value)}
                        className="sr-only"
                      />
                      <span className="font-display text-sm font-bold">
                        {option.value}
                      </span>
                      <span
                        className={`text-[11px] ${
                          selected ? "text-[#3B4656]" : "text-[#94A3B8]"
                        }`}
                      >
                        {option.detail}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* Risk Group */}
            <fieldset className="flex flex-col gap-2.5">
              <legend className="hud-label mb-1 text-[#94A3B8]">Risk</legend>
              <div className="grid grid-cols-2 gap-px bg-[#3B4656]">
                {RISK_OPTIONS.map((option) => {
                  const selected = risk === option.value;
                  return (
                    <label
                      key={option.value}
                      className={`relative flex cursor-pointer flex-col gap-0.5 p-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[-2px] has-[:focus-visible]:outline-[#D4A037] ${
                        selected
                          ? "bg-[#F2F1EE] text-[#0B0B0C]"
                          : "bg-[#121316] text-[#F2F1EE] hover:bg-[#2B3440]"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`${p}picker-risk`}
                        value={option.value}
                        checked={selected}
                        onChange={() => setRisk(option.value)}
                        className="sr-only"
                      />
                      <span className="font-display text-sm font-bold">
                        {option.value}
                      </span>
                      <span
                        className={`text-[11px] ${
                          selected ? "text-[#3B4656]" : "text-[#94A3B8]"
                        }`}
                      >
                        {option.detail}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="border-t border-[#3B4656] pt-4 text-xs leading-relaxed text-[#94A3B8]">
              <p className="hud-label mb-1.5 text-[9px] text-[#F2F1EE]">Rule Precedence</p>
              <ul className="space-y-1 font-mono-code text-[11px]">
                <li>
                  <span className="text-[#60A5FA]">Full AEGIS Lane</span>: Large OR
                  (Medium + High)
                </li>
                <li>
                  <span className="text-[#1F9D8B]">Fast Lane</span>: Small + Clear + Low
                </li>
                <li>
                  <span className="text-[#D4A037]">Standard Lane</span>: All other
                  combinations
                </li>
              </ul>
            </div>
          </div>

          {/* Recommendation Output */}
          <div
            data-testid="picker-recommendation"
            className="flex flex-col gap-6 bg-[#121316] p-7 md:p-10 lg:col-span-7"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#3B4656] pb-5">
              <div>
                <span
                  className={`hud-label inline-block border px-2.5 py-1 text-[10px] ${recommendation.badgeClasses}`}
                >
                  Recommended Lane
                </span>
                <h3 className="font-display mt-3 text-3xl font-bold text-[#F2F1EE]">
                  {recommendation.name}
                </h3>
                <p className="mt-1 font-mono-code text-xs text-[#94A3B8]">
                  Selection: {scope} · {clarity} · {risk} Risk
                </p>
              </div>
              <Link
                to={`/workflows?lane=${recommendation.id}`}
                className="hud-label inline-flex shrink-0 items-center gap-1.5 border border-[#D4A037] bg-[#2B3440] px-3.5 py-2 text-[10px] text-[#F2F1EE] transition-colors hover:bg-[#F2F1EE] hover:text-[#0B0B0C]"
              >
                Open {recommendation.name}
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>

            <p
              data-testid="picker-rationale"
              className="text-sm leading-relaxed text-[#94A3B8]"
            >
              {recommendation.rationale}
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              {recommendation.commands.map((cmd, idx) => (
                <span key={cmd} className="inline-flex items-center gap-1.5">
                  <span
                    className="font-mono-code border border-[#3B4656] bg-[#1A212B] px-2 py-0.5 text-[11px]"
                    style={{ color: recommendation.accent }}
                  >
                    {cmd}
                  </span>
                  {idx < recommendation.commands.length - 1 && (
                    <span aria-hidden="true" className="text-xs text-[#3B4656]">
                      →
                    </span>
                  )}
                </span>
              ))}
            </div>

            <div className="mt-auto border border-[#3B4656] bg-[#1A212B]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3B4656] px-4 py-2.5">
                <span className="hud-label text-[10px] text-[#94A3B8]">
                  Tailored Starter Prompt
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copy(
                      recommendation.starterPrompt,
                      "picker-prompt",
                      pickerPromptRef.current
                    )
                  }
                  className="hud-label inline-flex items-center gap-1.5 border border-[#3B4656] bg-[#2B3440] px-3 py-1 text-[10px] text-[#F2F1EE] transition-colors hover:border-[#D4A037]"
                >
                  {pickerCopied ? (
                    <>
                      <Check className="h-3 w-3 text-[#1F9D8B]" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      Copy starter prompt
                    </>
                  )}
                </button>
              </div>
              <pre
                ref={pickerPromptRef}
                data-testid="picker-prompt"
                className="font-mono-code overflow-x-auto whitespace-pre-wrap px-4 py-4 text-xs leading-relaxed text-[#F2F1EE]"
              >
                {recommendation.starterPrompt}
              </pre>
              {pickerFallback && (
                <p
                  role="status"
                  className="hud-label border-t border-[#3B4656] bg-[#2B3440] px-4 py-2 text-[10px] text-[#D4A037]"
                >
                  Press Ctrl/Cmd+C to copy
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function BeginnerGuidePage() {
  return (
    <WorkbenchShell sections={GUIDE_SECTIONS}>
      <BeginnerGuideContent />
    </WorkbenchShell>
  );
}
