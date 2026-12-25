import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  FileInput,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Terminal,
  AlertTriangle,
  Sparkles,
} from "lucide-react";
import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";
import {
  assetUrl,
  catalog,
  getAgentById,
  lanes,
  type AdaptiveLane,
  type LaneStage,
} from "../lib/catalog";

const WORKFLOW_SECTIONS = [
  { id: "lanes", number: "01", label: "Lanes" },
  { id: "pipeline", number: "02", label: "Pipeline" },
  { id: "smart-zone", number: "03", label: "Smart Zone" },
];

function getLaneScope(lane: AdaptiveLane): string {
  return lane.scope;
}

function getStageInputs(stage: LaneStage): string[] {
  return stage.inputs;
}

function getStageArtifacts(stage: LaneStage): string[] {
  return stage.artifacts;
}

function resolveLane(laneParam: string | null): AdaptiveLane {
  if (laneParam) {
    const matched = lanes.find((lane) => lane.id === laneParam);
    if (matched) return matched;
  }
  return lanes.find((lane) => lane.id === "standard-lane") ?? lanes[0];
}

function formatIndex(index: number): string {
  return String(index + 1).padStart(2, "0");
}

function LaneOverviewGrid({ lane }: { lane: AdaptiveLane }) {
  const scope = getLaneScope(lane);

  return (
    <div
      data-testid="lane-overview"
      className="grid w-full grid-cols-1 gap-px bg-[#3B4656] md:grid-cols-2 lg:grid-cols-4"
    >
      <div className="tactile-card flex flex-col gap-2.5 bg-[#161C27]/78 p-7 backdrop-blur-md hover:bg-[#1E2634]/88">
        <span className="hud-label text-[10px] text-[#94A3B8]">Scope Criteria</span>
        <p className="text-sm leading-relaxed text-[#F2F1EE]">{scope}</p>
      </div>

      <div className="tactile-card flex flex-col gap-2.5 bg-[#161C27]/78 p-7 backdrop-blur-md hover:bg-[#1E2634]/88">
        <span className="hud-label text-[10px] text-[#94A3B8]">Typical Effort</span>
        <p className="font-mono-code text-sm font-semibold text-[#D4A037]">
          {lane.typicalEffort}
        </p>
        <p className="text-xs text-[#94A3B8]">
          {lane.stages.length} ordered stages ·{" "}
          {lane.stages.filter((s) => s.goldfishGate).length} Goldfish Gate
          {lane.stages.filter((s) => s.goldfishGate).length === 1 ? "" : "s"}
        </p>
      </div>

      <div className="tactile-card flex flex-col gap-2.5 bg-[#161C27]/78 p-7 backdrop-blur-md hover:bg-[#1E2634]/88">
        <span className="hud-label inline-flex items-center gap-1.5 text-[10px] text-[#1F9D8B]">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          When to Use
        </span>
        <p className="text-sm leading-relaxed text-[#94A3B8]">{lane.whenToUse}</p>
      </div>

      <div className="tactile-card flex flex-col gap-2.5 bg-[#161C27]/78 p-7 backdrop-blur-md hover:bg-[#1E2634]/88">
        <span className="hud-label inline-flex items-center gap-1.5 text-[10px] text-[#E06C75]">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          When to Avoid
        </span>
        <p className="text-sm leading-relaxed text-[#94A3B8]">{lane.whenToAvoid}</p>
      </div>
    </div>
  );
}

function GoldfishGateCallout() {
  return (
    <div
      data-testid="goldfish-gate-callout"
      className="border-t border-[#D4A037]/50 bg-[#231D11] p-6 md:p-8"
    >
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 shrink-0 text-[#D4A037]" aria-hidden="true" />
          <h4 className="font-display text-base font-bold text-[#F2F1EE]">
            Goldfish Gate · Zero-Context Review
          </h4>
        </div>
        <span className="hud-label w-fit border border-[#D4A037] bg-[#3B2E12] px-2.5 py-1 text-[10px] text-[#D4A037]">
          Anti-bias checkpoint
        </span>
      </div>

      <p className="mt-3 max-w-[78ch] text-sm leading-relaxed text-[#94A3B8]">
        A Goldfish Gate runs in a fresh, zero-context session that sees only the artifact
        under review, <code className="font-mono-code text-[#F2F1EE]">GLOSSARY.md</code>,
        and referenced ADRs—never the authoring thread—preventing confirmation bias
        before work advances.
      </p>

      <div className="mt-5 grid grid-cols-1 gap-px bg-[#D4A037]/30 md:grid-cols-2">
        <div className="flex flex-col gap-2 bg-[#1A212B] p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="hud-label text-[10px] text-[#60A5FA]">
              Optional Google EGM Plugin
            </span>
            <span className="font-mono-code text-[10px] text-[#94A3B8]">When installed</span>
          </div>
          <p className="text-xs leading-relaxed text-[#94A3B8]">
            Runs structured multi-pass zero-context reviews with{" "}
            <code className="font-mono-code text-[#F2F1EE]">/egm-review</code> and
            resolves triaged findings via{" "}
            <code className="font-mono-code text-[#F2F1EE]">/egm-resolve</code>.
          </p>
        </div>

        <div className="flex flex-col gap-2 bg-[#1A212B] p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="hud-label text-[10px] text-[#1F9D8B]">
              Built-in reviewer fallback
            </span>
            <span className="font-mono-code text-[10px] text-[#1F9D8B]">
              Out of the box
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[#94A3B8]">
            When EGM is absent, AEGIS automatically dispatches the native zero-context{" "}
            <code className="font-mono-code text-[#F2F1EE]">reviewer</code> subagent with
            isolated context and report-only write boundaries.
          </p>
        </div>
      </div>
    </div>
  );
}

interface StageDetailPanelProps {
  lane: AdaptiveLane;
  stage: LaneStage;
  stageIndex: number;
}

function StageDetailPanel({ lane, stage, stageIndex }: StageDetailPanelProps) {
  const inputs = getStageInputs(stage);
  const artifacts = getStageArtifacts(stage);
  const agent = stage.assignedSubagent ? getAgentById(stage.assignedSubagent) : undefined;

  return (
    <div
      data-testid="stage-detail-panel"
      className="border-t border-[#3B4656] bg-[#121316]"
    >
      <div className="flex flex-col gap-3 border-b border-[#3B4656] bg-[#1A212B] px-6 py-5 md:flex-row md:items-center md:justify-between md:px-10">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="hud-label text-[10px] text-[#94A3B8]">
              {lane.name} · Stage {formatIndex(stageIndex)} / {formatIndex(lane.stages.length - 1)}
            </span>
            {stage.goldfishGate && (
              <span className="hud-label inline-flex items-center gap-1 border border-[#D4A037] bg-[#3B2E12] px-2 py-0.5 text-[10px] text-[#D4A037]">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Goldfish Gate
              </span>
            )}
          </div>
          <h3 className="font-display text-2xl font-bold text-[#F2F1EE]">{stage.title}</h3>
        </div>

        <div className="flex items-center gap-2 border border-[#3B4656] bg-[#121316] px-3 py-2 md:max-w-[360px]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1F9D8B]" aria-hidden="true" />
          <div className="min-w-0">
            <span className="hud-label block text-[9px] text-[#94A3B8]">
              Exit Criterion
            </span>
            <p className="text-xs text-[#F2F1EE]">{stage.exitCriterion}</p>
          </div>
        </div>
      </div>

      <div className="grid w-full grid-cols-1 gap-px bg-[#3B4656] lg:grid-cols-3">
        {/* Purpose + Inputs & Artifacts */}
        <div className="flex flex-col gap-6 bg-[#121316] p-6 md:p-8 lg:col-span-2">
          <div>
            <span className="hud-label text-[10px] text-[#94A3B8]">Purpose</span>
            <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-[#F2F1EE]">
              {stage.purpose}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-px bg-[#3B4656] sm:grid-cols-2">
            <div className="flex flex-col gap-3 bg-[#1A212B] p-5">
              <span className="hud-label inline-flex items-center gap-1.5 text-[10px] text-[#60A5FA]">
                <FileInput className="h-3.5 w-3.5" aria-hidden="true" />
                Inputs
              </span>
              {inputs.length > 0 ? (
                <ul className="space-y-1.5 text-xs text-[#F2F1EE]">
                  {inputs.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-1 w-1 shrink-0 bg-[#60A5FA]"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#94A3B8]">Preceding stage context</p>
              )}
            </div>

            <div className="flex flex-col gap-3 bg-[#1A212B] p-5">
              <span className="hud-label inline-flex items-center gap-1.5 text-[10px] text-[#1F9D8B]">
                <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Artifacts
              </span>
              {artifacts.length > 0 ? (
                <ul className="space-y-1.5 text-xs text-[#F2F1EE]">
                  {artifacts.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-1 w-1 shrink-0 bg-[#1F9D8B]"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#94A3B8]">Verified repository state</p>
              )}
            </div>
          </div>
        </div>

        {/* Assigned Subagent + Invoked Skills */}
        <div className="flex flex-col gap-px bg-[#3B4656]">
          <div className="flex flex-col gap-3 bg-[#121316] p-6">
            <span className="hud-label text-[10px] text-[#94A3B8]">
              Assigned Subagent
            </span>
            {stage.assignedSubagent ? (
              <Link
                to={`/agents/${stage.assignedSubagent}`}
                className="group flex items-center gap-3 border border-[#3B4656] bg-[#1A212B] p-3.5 transition-colors hover:border-[#D4A037] hover:bg-[#2B3440] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
              >
                {agent && (
                  <img
                    src={assetUrl(agent.mascotAsset)}
                    alt={`${agent.name} mascot`}
                    className="h-11 w-11 shrink-0 object-contain"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-code text-sm font-semibold text-[#F2F1EE] group-hover:text-[#D4A037]">
                      {stage.assignedSubagent}
                    </span>
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-[#94A3B8] group-hover:text-[#D4A037]"
                      aria-hidden="true"
                    />
                  </div>
                  {agent && (
                    <span className="hud-label mt-0.5 block text-[9px] text-[#1F9D8B]">
                      {agent.reportOnlyWriter
                        ? "Report-only writer"
                        : agent.permissionTier}
                    </span>
                  )}
                </div>
              </Link>
            ) : (
              <div className="border border-[#3B4656] bg-[#1A212B] p-3.5">
                <span className="font-mono-code text-xs text-[#94A3B8]">
                  Direct / Orchestrator
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-1 flex-col gap-3 bg-[#121316] p-6">
            <span className="hud-label inline-flex items-center gap-1.5 text-[10px] text-[#94A3B8]">
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              Invoked Skills ({stage.skills.length})
            </span>
            <div className="flex flex-col gap-2">
              {stage.skills.map((skillId) => {
                const entry = catalog.skills.find((s) => s.id === skillId);
                return (
                  <Link
                    key={skillId}
                    to={`/catalog?tab=skills#${skillId}`}
                    className="group flex items-center justify-between gap-3 border border-[#3B4656] bg-[#1A212B] px-3.5 py-2.5 transition-colors hover:border-[#D4A037] hover:bg-[#2B3440] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
                  >
                    <div className="min-w-0">
                      <span className="font-mono-code block text-xs font-semibold text-[#D4A037]">
                        {entry?.command ?? `/${skillId}`}
                      </span>
                      {entry && (
                        <span className="mt-0.5 block truncate text-[11px] text-[#94A3B8]">
                          {entry.category}
                        </span>
                      )}
                    </div>
                    <span className="font-mono-code shrink-0 text-[10px] text-[#1F9D8B]">
                      {entry ? `~${entry.indexTokens} tok` : "View"}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {stage.goldfishGate && <GoldfishGateCallout />}
    </div>
  );
}

export function WorkflowsContent({ embedded = false }: { embedded?: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [localLaneId, setLocalLaneId] = useState<string>("standard-lane");
  const activeLane = resolveLane(embedded ? localLaneId : searchParams.get("lane"));
  const [selectedStageId, setSelectedStageId] = useState<string>(
    activeLane.stages[0]?.id ?? ""
  );

  // Sync stage selection if active lane changes via URL query parameter or tab switch
  useEffect(() => {
    if (!activeLane.stages.some((stage) => stage.id === selectedStageId)) {
      setSelectedStageId(activeLane.stages[0]?.id ?? "");
    }
  }, [activeLane, selectedStageId]);

  const activeStageIndex = Math.max(
    0,
    activeLane.stages.findIndex((stage) => stage.id === selectedStageId)
  );
  const activeStage = activeLane.stages[activeStageIndex] ?? activeLane.stages[0];

  function handleSelectLane(laneId: string) {
    const nextLane = resolveLane(laneId);
    setSelectedStageId(nextLane.stages[0]?.id ?? "");
    if (embedded) {
      setLocalLaneId(laneId);
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.set("lane", laneId);
    setSearchParams(next, { replace: true });
  }

  const p = embedded ? "home-wf-" : "";
  const HeadingTag = embedded ? "h2" : "h1";

  return (
    <>
      {/* Section 01 / Lanes */}
      <section id={embedded ? "home-lanes" : "lanes"} className="bg-transparent">
        {!embedded && (
          <SectionEyebrow
            number="01"
            title="Lanes"
            meta="Select right-sized delivery path"
          />
        )}

        <div className="border-b border-[#3B4656]/70 bg-[#0D1017]/65 px-6 py-12 backdrop-blur-md md:px-14 md:py-16">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <HeadingTag className="font-display text-3xl font-bold text-[#F2F1EE] md:text-4xl">
                Adaptive Workflow Lanes
              </HeadingTag>
              <p className="mt-3 max-w-[68ch] text-base leading-relaxed text-[#94A3B8]">
                Match process weight to task scope and risk. Switch between Fast Lane,
                Standard Lane, and Full AEGIS Lane to inspect stages, Goldfish Gates,
                assigned Subagents, and Skills.
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
              <span className="hud-label text-[#1F9D8B]">
                {lanes.length} lanes · {activeLane.stages.length} active stages
              </span>
              {embedded && (
                <Link
                  to="/workflows"
                  className="hud-label text-[#D4A037] hover:underline"
                >
                  Open full page →
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Interactive Lane Selector */}
        <div
          role="tablist"
          aria-label="Adaptive Workflow Lanes"
          className="grid w-full grid-cols-1 gap-px border-b border-[#3B4656] bg-[#3B4656] md:grid-cols-3"
        >
          {lanes.map((lane, index) => {
            const isSelected = lane.id === activeLane.id;
            const gateCount = lane.stages.filter((s) => s.goldfishGate).length;
            return (
              <button
                key={lane.id}
                type="button"
                role="tab"
                id={`${p}tab-${lane.id}`}
                aria-selected={isSelected}
                aria-controls={`${p}pipeline-panel`}
                onClick={() => handleSelectLane(lane.id)}
                className={`tactile-card flex flex-col gap-2 px-6 py-6 text-left transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4A037] md:px-10 md:py-7 ${
                  isSelected
                    ? "border-t-2 border-[#D4A037] bg-[#2B3440]"
                    : "border-t-2 border-transparent bg-[#1A212B] hover:bg-[#222B37]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`hud-label text-[10px] ${
                      isSelected ? "text-[#D4A037]" : "text-[#94A3B8]"
                    }`}
                  >
                    Lane {formatIndex(index)}
                  </span>
                  <span className="font-mono-code text-[11px] text-[#94A3B8]">
                    {lane.stages.length} stages · {gateCount}{" "}
                    {gateCount === 1 ? "gate" : "gates"}
                  </span>
                </div>
                <span className="font-display text-lg font-bold text-[#F2F1EE]">
                  {lane.name}
                </span>
                <span className="text-xs text-[#94A3B8]">{lane.typicalEffort}</span>
              </button>
            );
          })}
        </div>

        <LaneOverviewGrid lane={activeLane} />
      </section>

      {/* Section 02 / Pipeline */}
      <section id={embedded ? "home-pipeline" : "pipeline"} className="bg-transparent">
        {!embedded && (
          <SectionEyebrow
            number="02"
            title="Pipeline"
            meta={`${activeLane.name} · Click any stage to inspect`}
          />
        )}

        <div id={`${p}pipeline-panel`} role="tabpanel" aria-labelledby={`${p}tab-${activeLane.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#3B4656] px-6 py-5 md:px-14">
            <p className="font-mono-code text-xs text-[#94A3B8]">
              Ordered execution stages for{" "}
              <span className="font-semibold text-[#F2F1EE]">{activeLane.name}</span>
            </p>
            <div className="flex items-center gap-4">
              <span className="hud-label inline-flex items-center gap-1.5 text-[10px] text-[#D4A037]">
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 border border-[#D4A037] bg-[#3B2E12]"
                />
                Goldfish Gate
              </span>
              <span className="hud-label inline-flex items-center gap-1.5 text-[10px] text-[#94A3B8]">
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 border border-[#3B4656] bg-[#1A212B]"
                />
                Standard stage
              </span>
            </div>
          </div>

          {/* Clickable Ordered Stage Diagram */}
          <div
            data-testid="pipeline-diagram"
            className="grid w-full grid-cols-1 gap-px bg-[#3B4656] sm:grid-cols-2 lg:grid-cols-3"
          >
            {activeLane.stages.map((stage, index) => {
              const isSelected = stage.id === activeStage?.id;
              const isGold = stage.goldfishGate;

              const containerClasses = isGold
                ? isSelected
                  ? "border-t-2 border-[#D4A037] bg-[#3B2E12]/70 ring-1 ring-inset ring-[#D4A037]"
                  : "border-t-2 border-[#D4A037] bg-[#231D11] hover:bg-[#2E2514]"
                : isSelected
                  ? "border-t-2 border-[#F2F1EE] bg-[#2B3440] ring-1 ring-inset ring-[#F2F1EE]/40"
                  : "border-t-2 border-transparent bg-[#1A212B] hover:bg-[#222B37]";

              return (
                <button
                  key={stage.id}
                  type="button"
                  aria-pressed={isSelected}
                  data-goldfish-gate={isGold ? "true" : "false"}
                  onClick={() => setSelectedStageId(stage.id)}
                  className={`tactile-card flex flex-col justify-between gap-5 p-6 text-left transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4A037] md:p-7 ${containerClasses}`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={`font-mono-code text-xs font-semibold ${
                        isGold ? "text-[#D4A037]" : "text-[#94A3B8]"
                      }`}
                    >
                      {formatIndex(index)}
                    </span>

                    <div className="flex items-center gap-2">
                      {isGold && (
                        <span className="hud-label inline-flex items-center gap-1 border border-[#D4A037] bg-[#3B2E12] px-2 py-0.5 text-[9px] text-[#D4A037]">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          Goldfish Gate
                        </span>
                      )}
                      {index < activeLane.stages.length - 1 && (
                        <ArrowRight
                          className="h-3.5 w-3.5 text-[#3B4656]"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <span className="font-display block text-base font-bold text-[#F2F1EE]">
                      {stage.title}
                    </span>
                    <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-[#94A3B8]">
                      {stage.purpose}
                    </span>
                  </div>

                  <div className="flex w-full items-center justify-between gap-2 border-t border-[#3B4656]/70 pt-3">
                    <span className="font-mono-code text-[11px] text-[#1F9D8B]">
                      {stage.assignedSubagent ?? "Direct / Orchestrator"}
                    </span>
                    <span className="font-mono-code text-[10px] text-[#94A3B8]">
                      {stage.skills.length} skill{stage.skills.length === 1 ? "" : "s"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {activeStage && (
            <StageDetailPanel
              lane={activeLane}
              stage={activeStage}
              stageIndex={activeStageIndex}
            />
          )}
        </div>
      </section>

      {/* Section 03 / Smart Zone */}
      <section
        id={embedded ? "home-smart-zone" : "smart-zone"}
        data-testid="smart-zone-section"
        className="bg-transparent"
      >
        {!embedded && (
          <SectionEyebrow
            number="03"
            title="Smart Zone"
            meta="Context-window hygiene"
          />
        )}

        <div className="grid w-full grid-cols-1 gap-px bg-[#3B4656] lg:grid-cols-3">
          <div className="flex flex-col justify-between gap-5 bg-[#1A212B] p-7 md:p-10 lg:col-span-2">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <RefreshCw className="h-5 w-5 text-[#1F9D8B]" aria-hidden="true" />
                <h2 className="font-display text-2xl font-bold text-[#F2F1EE]">
                  Stay in the Smart Zone between stages
                </h2>
              </div>
              <p className="max-w-[68ch] text-sm leading-relaxed text-[#94A3B8]">
                Each stage handoff resets reasoning into a fresh Subagent context window
                below the ~40% <span className="text-[#1F9D8B]">Smart Zone</span>{" "}
                threshold, keeping instructions sharp and preventing drift into the{" "}
                <span className="text-[#E06C75]">Dumb Zone</span>. During long interactive
                sessions, run{" "}
                <code className="font-mono-code border border-[#3B4656] bg-[#121316] px-1.5 py-0.5 text-[#D4A037]">
                  /compact
                </code>{" "}
                at phase boundaries to summarize history before context noise builds up.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/#performance"
                className="hud-label inline-flex items-center gap-2 whitespace-nowrap bg-[#F2F1EE] px-4 py-2.5 font-semibold text-[#0B0B0C] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                View performance charts
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </Link>
              <Link
                to="/guide"
                className="hud-label inline-flex items-center gap-2 whitespace-nowrap border border-[#3B4656] bg-[#121316] px-4 py-2.5 text-[#F2F1EE] transition-colors hover:border-[#D4A037] hover:text-[#D4A037]"
              >
                Start Beginner Guide
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-px bg-[#3B4656]">
            <div className="flex flex-col gap-1.5 bg-[#121316] p-6">
              <span className="hud-label text-[10px] text-[#1F9D8B]">
                Fresh-window resets
              </span>
              <p className="text-xs leading-relaxed text-[#94A3B8]">
                Every dispatched Subagent begins with a clean context, bounded Skill
                roster, and explicit read/write tool permissions.
              </p>
            </div>
            <div className="flex flex-col gap-1.5 bg-[#121316] p-6">
              <span className="hud-label text-[10px] text-[#D4A037]">
                Compaction habit
              </span>
              <p className="text-xs leading-relaxed text-[#94A3B8]">
                Pair <code className="font-mono-code text-[#F2F1EE]">/compact</code> with{" "}
                <code className="font-mono-code text-[#F2F1EE]">/handoff</code> whenever
                switching tasks or sessions mid-phase.
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function WorkflowsPage() {
  return (
    <WorkbenchShell sections={WORKFLOW_SECTIONS}>
      <WorkflowsContent />
    </WorkbenchShell>
  );
}
