import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Copy } from "lucide-react";
import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";
import {
  ObsidianGuideGraph,
  type GraphFilter,
} from "../components/ObsidianGuideGraph";
import { useClipboard } from "../lib/useClipboard";

const GUIDE_SECTIONS = [
  { id: "picker", number: "01", label: "Lane Picker" },
  { id: "guide-graph", number: "02", label: "Lane Map" },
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

const SCOPE_OPTIONS: Array<{ value: TaskScope; detail: string }> = [
  { value: "Small", detail: "1–2 files" },
  { value: "Medium", detail: "1–3 tickets" },
  { value: "Large", detail: "Epic / multi-mod" },
];

const CLARITY_OPTIONS: Array<{ value: TaskClarity; detail: string }> = [
  { value: "Clear", detail: "Settled" },
  { value: "Ambiguous", detail: "Open questions" },
];

const RISK_OPTIONS: Array<{ value: TaskRisk; detail: string }> = [
  { value: "Low", detail: "Easy rollback" },
  { value: "High", detail: "Cross-cutting" },
];

export function BeginnerGuideContent({ embedded = false }: { embedded?: boolean }) {
  const { copiedKey, fallbackKey, copy } = useClipboard(2000);
  const pickerPromptRef = useRef<HTMLPreElement | null>(null);

  const [scope, setScope] = useState<TaskScope>("Small");
  const [clarity, setClarity] = useState<TaskClarity>("Clear");
  const [risk, setRisk] = useState<TaskRisk>("Low");
  const [graphFilter, setGraphFilter] = useState<GraphFilter>(() =>
    recommendLane("Small", "Clear", "Low").id
  );

  const recommendation = recommendLane(scope, clarity, risk);
  const pickerCopied = copiedKey === "picker-prompt";
  const pickerFallback = fallbackKey === "picker-prompt";
  const p = embedded ? "home-" : "";
  const HeadingTag = embedded ? "h2" : "h1";

  const handleSelectPicker = (
    nextScope: TaskScope,
    nextClarity: TaskClarity,
    nextRisk: TaskRisk
  ) => {
    setScope(nextScope);
    setClarity(nextClarity);
    setRisk(nextRisk);
    const nextRec = recommendLane(nextScope, nextClarity, nextRisk);
    setGraphFilter(nextRec.id);
  };

  return (
    <>
      {/* Clean intro header */}
      <header className="bg-[#0C0E14]/90 px-6 py-10 md:px-14 md:py-12 lg:pr-72">
        <p className="hud-label text-[#D4A037]">Usage Guide</p>
        <div className="mt-2 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <HeadingTag className="font-display text-3xl font-bold tracking-tight text-[#F2F1EE] md:text-4xl">
              Guide
            </HeadingTag>
            <p className="mt-2 max-w-[68ch] text-base leading-relaxed text-[#94A3B8]">
              Understand how Skills, Subagents, and Adaptive Workflow Lanes fit together,
              inspect ready-to-use prompts, and pick the right lane for your task.
            </p>
          </div>
          {embedded && (
            <Link to="/guide" className="hud-label shrink-0 text-[#D4A037] hover:underline">
              Open full guide →
            </Link>
          )}
        </div>
      </header>

      {/* 01 / Lane & Prompt Picker — ask Scope/Clarity/Risk first */}
      <section id={`${p}picker`} aria-labelledby={`${p}picker-heading`}>
        {!embedded && (
          <SectionEyebrow
            number="01"
            title="Lane Picker"
            meta="Scope · Clarity · Risk"
          />
        )}
        <h2 id={`${p}picker-heading`} className="sr-only">
          Lane &amp; Prompt Picker
        </h2>

        <div className="px-6 py-8 md:px-14 md:py-10">
          {/* Single Unified Card: Bigger "Not sure where to start?" + 3 Illustrative Selectors + Recommended Lane */}
          <div className="flex flex-col gap-8 rounded-2xl bg-[#14171F] p-7 shadow-[0_8px_28px_rgba(0,0,0,0.42)] md:p-10">
            <div>
              <h3 className="font-display text-3xl font-bold tracking-tight text-[#F2F1EE] md:text-4xl">
                Not sure where to start?
              </h3>
              <p className="mt-2 max-w-[64ch] text-base text-[#94A3B8]">
                Answer three quick questions about your task to pick the right workflow lane.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <fieldset className="flex flex-col gap-2">
                <legend className="hud-label text-[#F2F1EE]">Scope</legend>
                <p className="mb-1 text-xs leading-relaxed text-[#94A3B8]">
                  Scope of the project or feature
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {SCOPE_OPTIONS.map((option) => {
                    const selected = scope === option.value;
                    return (
                      <label
                        key={option.value}
                        className={`relative flex cursor-pointer flex-col gap-0.5 rounded-lg border p-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[-2px] has-[:focus-visible]:outline-[#D4A037] ${
                          selected
                            ? "border-[#F2F1EE] bg-[#F2F1EE] text-[#0B0B0C]"
                            : "border-[#2A3446] bg-[#0B0D13] text-[#F2F1EE] hover:border-[#475569] hover:bg-[#1E2634]"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`${p}picker-scope`}
                          value={option.value}
                          checked={selected}
                          onChange={() => handleSelectPicker(option.value, clarity, risk)}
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

              <fieldset className="flex flex-col gap-2">
                <legend className="hud-label text-[#F2F1EE]">Clarity</legend>
                <p className="mb-1 text-xs leading-relaxed text-[#94A3B8]">
                  Clarity of the feature in your head or documentation
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {CLARITY_OPTIONS.map((option) => {
                    const selected = clarity === option.value;
                    return (
                      <label
                        key={option.value}
                        className={`relative flex cursor-pointer flex-col gap-0.5 rounded-lg border p-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[-2px] has-[:focus-visible]:outline-[#D4A037] ${
                          selected
                            ? "border-[#F2F1EE] bg-[#F2F1EE] text-[#0B0B0C]"
                            : "border-[#2A3446] bg-[#0B0D13] text-[#F2F1EE] hover:border-[#475569] hover:bg-[#1E2634]"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`${p}picker-clarity`}
                          value={option.value}
                          checked={selected}
                          onChange={() => handleSelectPicker(scope, option.value, risk)}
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

              <fieldset className="flex flex-col gap-2">
                <legend className="hud-label text-[#F2F1EE]">Risk</legend>
                <p className="mb-1 text-xs leading-relaxed text-[#94A3B8]">
                  Risk of implementing this feature
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {RISK_OPTIONS.map((option) => {
                    const selected = risk === option.value;
                    return (
                      <label
                        key={option.value}
                        className={`relative flex cursor-pointer flex-col gap-0.5 rounded-lg border p-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[-2px] has-[:focus-visible]:outline-[#D4A037] ${
                          selected
                            ? "border-[#F2F1EE] bg-[#F2F1EE] text-[#0B0B0C]"
                            : "border-[#2A3446] bg-[#0B0D13] text-[#F2F1EE] hover:border-[#475569] hover:bg-[#1E2634]"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`${p}picker-risk`}
                          value={option.value}
                          checked={selected}
                          onChange={() => handleSelectPicker(scope, clarity, option.value)}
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
            </div>

            {/* Recommended Lane inside the same card */}
            <div
              data-testid="picker-recommendation"
              className="flex flex-col gap-4 border-t border-white/10 pt-7"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <span
                    className={`hud-label inline-block border px-2.5 py-1 text-[10px] ${recommendation.badgeClasses}`}
                  >
                    Recommended Lane
                  </span>
                  <h3 className="font-display mt-2.5 text-3xl font-bold text-[#F2F1EE]">
                    {recommendation.name}
                  </h3>
                  <p className="mt-1 font-mono-code text-xs text-[#94A3B8]">
                    Selection: {scope} · {clarity} · {risk} Risk
                  </p>
                </div>
                <Link
                  to={`/workflows?lane=${recommendation.id}`}
                  className="hud-label inline-flex shrink-0 items-center gap-1.5 border border-[#D4A037] bg-[#161C27] px-3.5 py-2 text-[10px] text-[#F2F1EE] transition-colors hover:bg-[#F2F1EE] hover:text-[#0B0B0C]"
                >
                  Open {recommendation.name}
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>

              <p
                data-testid="picker-rationale"
                className="max-w-[78ch] text-sm leading-relaxed text-[#CBD5E1]"
              >
                {recommendation.rationale}
              </p>

              <div className="flex flex-wrap items-center gap-1.5">
                {recommendation.commands.map((cmd, idx) => (
                  <span key={cmd} className="inline-flex items-center gap-1.5">
                    <span
                      className="font-mono-code border border-[#3B4656] bg-[#161C27] px-2 py-0.5 text-[11px]"
                      style={{ color: recommendation.accent }}
                    >
                      {cmd}
                    </span>
                    {idx < recommendation.commands.length - 1 && (
                      <span aria-hidden="true" className="text-xs text-[#475569]">
                        →
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 02 / Recommended-Lane Obsidian Graph + Starter Prompt directly beneath it */}
      <section id={`${p}guide-graph`} aria-labelledby={`${p}guide-graph-heading`}>
        {!embedded && (
          <SectionEyebrow
            number="02"
            title="Lane Map"
            meta="Visualizing your recommended lane"
          />
        )}
        <h2 id={`${p}guide-graph-heading`} className="sr-only">
          Interactive Guide Map
        </h2>
        <ObsidianGuideGraph
          activeFilter={graphFilter}
          onFilterChange={setGraphFilter}
        />

        <div className="px-6 pb-10 md:px-14 md:pb-12">
          <div
            data-testid="picker-prompt-card"
            className="overflow-hidden rounded-2xl bg-[#14171F] shadow-[0_8px_28px_rgba(0,0,0,0.42)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#1A1E28] px-6 py-3.5">
              <span className="hud-label text-[10px] text-[#CBD5E1]">
                Prompt for the agent to run {recommendation.name}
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
                className="hud-label inline-flex items-center gap-1.5 rounded-md bg-[#0F1218] px-3 py-1.5 text-[10px] text-[#F2F1EE] transition-colors hover:text-[#2DD4BF]"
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
              className="font-mono-code overflow-x-auto whitespace-pre-wrap bg-[#0B0D13] px-6 py-5 text-xs leading-relaxed text-[#F2F1EE]"
            >
              {recommendation.starterPrompt}
            </pre>
            {pickerFallback && (
              <p
                role="status"
                className="hud-label bg-[#1A212B] px-6 py-2.5 text-[10px] text-[#D4A037]"
              >
                Press Ctrl/Cmd+C to copy
              </p>
            )}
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
