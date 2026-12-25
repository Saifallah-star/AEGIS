import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CheckCircle2,
  ChevronRight,
  FileInput,
  GripHorizontal,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  AlertTriangle,
  Sparkles,
  ArrowRight,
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

const MAX_DRAG_X = 28;
const MAX_DRAG_Y = 20;
const DRAG_THRESHOLD = 6;

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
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
  const gateCount = lane.stages.filter((s) => s.goldfishGate).length;

  return (
    <div className="lane-spec-reveal px-5 pb-5 pt-2 md:px-6 md:pb-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="hud-label text-[9px] text-[#2DD4BF]">
          Specification · {lane.name}
        </p>
        <span className="font-mono-code text-[11px] text-[#94A3B8]">
          {lane.stages.length} stages · {gateCount} Goldfish Gate{gateCount === 1 ? "" : "s"}
        </span>
      </div>

      <div
        data-testid="lane-overview"
        className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2"
      >
        <div className="rounded-xl bg-[#0F1218] p-3.5">
          <span className="hud-label text-[9px] text-[#94A3B8]">Scope Criteria</span>
          <p className="mt-1.5 text-xs leading-relaxed text-[#F2F1EE]">{lane.scope}</p>
        </div>

        <div className="rounded-xl bg-[#0F1218] p-3.5">
          <span className="hud-label text-[9px] text-[#94A3B8]">Typical Effort</span>
          <p className="font-mono-code mt-1.5 text-sm font-semibold text-[#F2F1EE]">
            {lane.typicalEffort}
          </p>
          <p className="mt-1 text-[11px] text-[#94A3B8]">
            {lane.stages.length} ordered stages · {gateCount} Goldfish Gate
            {gateCount === 1 ? "" : "s"}
          </p>
        </div>

        <div className="rounded-xl bg-[#0F1218] p-3.5">
          <span className="hud-label inline-flex items-center gap-1.5 text-[9px] text-[#2DD4BF]">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            When to Use
          </span>
          <p className="mt-1.5 text-xs leading-relaxed text-[#CBD5E1]">{lane.whenToUse}</p>
        </div>

        <div className="rounded-xl bg-[#0F1218] p-3.5">
          <span className="hud-label inline-flex items-center gap-1.5 text-[9px] text-[#E06C75]">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            When to Avoid
          </span>
          <p className="mt-1.5 text-xs leading-relaxed text-[#CBD5E1]">{lane.whenToAvoid}</p>
        </div>
      </div>
    </div>
  );
}

function GoldfishGateCallout() {
  return (
    <div
      data-testid="goldfish-gate-callout"
      className="bg-[#191B24] p-6 md:p-7"
    >
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 shrink-0 text-[#D4A037]" aria-hidden="true" />
          <h4 className="font-display text-base font-bold text-[#F2F1EE]">
            Goldfish Gate · Zero-Context Review
          </h4>
        </div>
        <span className="hud-label w-fit rounded-full bg-[#242836] px-3 py-0.5 text-[9px] text-[#D4A037]">
          Anti-bias checkpoint
        </span>
      </div>

      <p className="mt-3 max-w-[78ch] text-sm leading-relaxed text-[#CBD5E1]">
        A Goldfish Gate runs in a fresh, zero-context session that sees only the artifact
        under review, <code className="font-mono-code text-[#F2F1EE]">GLOSSARY.md</code>,
        and referenced ADRs—never the authoring thread—preventing confirmation bias
        before work advances.
      </p>

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2 rounded-xl bg-[#0F1218] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="hud-label text-[9px] text-[#CBD5E1]">
              Optional Google EGM Plugin
            </span>
            <span className="font-mono-code text-[10px] text-[#94A3B8]">When installed</span>
          </div>
          <p className="text-xs leading-relaxed text-[#CBD5E1]">
            Runs structured multi-pass zero-context reviews with{" "}
            <code className="font-mono-code text-[#F2F1EE]">/egm-review</code> and
            resolves triaged findings via{" "}
            <code className="font-mono-code text-[#F2F1EE]">/egm-resolve</code>.
          </p>
        </div>

        <div className="flex flex-col gap-2 rounded-xl bg-[#0F1218] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="hud-label text-[9px] text-[#2DD4BF]">
              Built-in reviewer fallback
            </span>
            <span className="font-mono-code text-[10px] text-[#2DD4BF]">
              Out of the box
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[#CBD5E1]">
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
  const agent = stage.assignedSubagent ? getAgentById(stage.assignedSubagent) : undefined;

  return (
    <div
      data-testid="stage-detail-panel"
      className="mt-6 overflow-hidden rounded-2xl bg-[#14171F] shadow-[0_8px_28px_rgba(0,0,0,0.42)]"
    >
      <div className="flex flex-col gap-3 bg-[#1A1E28] px-6 py-5 md:flex-row md:items-center md:justify-between md:px-8">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="hud-label text-[10px] text-[#94A3B8]">
              {lane.name} · Stage {formatIndex(stageIndex)} / {formatIndex(lane.stages.length - 1)}
            </span>
            {stage.goldfishGate && (
              <span className="hud-label inline-flex items-center gap-1 rounded-full bg-[#242836] px-2.5 py-0.5 text-[9px] text-[#D4A037]">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Goldfish Gate
              </span>
            )}
          </div>
          <h3 className="font-display text-2xl font-bold text-[#F2F1EE]">{stage.title}</h3>
        </div>

        <div className="flex items-center gap-2.5 rounded-xl bg-[#0F1218] px-4 py-2.5 md:max-w-[360px]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2DD4BF]" aria-hidden="true" />
          <div className="min-w-0">
            <span className="hud-label block text-[9px] text-[#2DD4BF]">
              Exit Criterion
            </span>
            <p className="text-xs text-[#F2F1EE]">{stage.exitCriterion}</p>
          </div>
        </div>
      </div>

      <div className="grid w-full grid-cols-1 gap-6 p-6 md:p-8 lg:grid-cols-3">
        {/* Purpose + Compact Inputs & Artifacts sub-cards */}
        <div className="flex flex-col gap-5 lg:col-span-2">
          <div>
            <span className="hud-label text-[10px] text-[#94A3B8]">Purpose</span>
            <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-[#F2F1EE]">
              {stage.purpose}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-3 rounded-xl bg-[#0F1218] p-4">
              <span className="hud-label inline-flex items-center gap-1.5 text-[9px] text-[#CBD5E1]">
                <FileInput className="h-3.5 w-3.5" aria-hidden="true" />
                Inputs
              </span>
              {stage.inputs.length > 0 ? (
                <ul className="space-y-1.5 text-xs text-[#CBD5E1]">
                  {stage.inputs.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#64748B]"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#94A3B8]">Preceding stage context</p>
              )}
            </div>

            <div className="flex flex-col gap-3 rounded-xl bg-[#0F1218] p-4">
              <span className="hud-label inline-flex items-center gap-1.5 text-[9px] text-[#2DD4BF]">
                <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Artifacts
              </span>
              {stage.artifacts.length > 0 ? (
                <ul className="space-y-1.5 text-xs text-[#CBD5E1]">
                  {stage.artifacts.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2DD4BF]"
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

        {/* Assigned Subagent + Invoked Skills sub-panels */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2.5 rounded-xl bg-[#0F1218] p-4">
            <span className="hud-label text-[9px] text-[#94A3B8]">
              Assigned Subagent
            </span>
            {stage.assignedSubagent ? (
              <Link
                to={`/agents/${stage.assignedSubagent}`}
                className="group flex items-center gap-3 rounded-lg bg-[#1A1E28] p-3 transition-colors hover:bg-[#232836] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
              >
                {agent && (
                  <img
                    src={assetUrl(agent.mascotAsset)}
                    alt={`${agent.name} mascot`}
                    loading="lazy"
                    decoding="async"
                    className="h-10 w-10 shrink-0 object-contain"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-code text-sm font-semibold text-[#F2F1EE] group-hover:text-[#2DD4BF]">
                      {stage.assignedSubagent}
                    </span>
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-[#94A3B8] group-hover:text-[#2DD4BF]"
                      aria-hidden="true"
                    />
                  </div>
                  {agent && (
                    <span className="hud-label mt-0.5 block text-[9px] text-[#2DD4BF]">
                      {agent.reportOnlyWriter
                        ? "Report-only writer"
                        : agent.permissionTier}
                    </span>
                  )}
                </div>
              </Link>
            ) : (
              <div className="rounded-lg bg-[#1A1E28] p-3">
                <span className="font-mono-code text-xs text-[#94A3B8]">
                  Direct / Orchestrator
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-1 flex-col gap-2.5 rounded-xl bg-[#0F1218] p-4">
            <span className="hud-label inline-flex items-center gap-1.5 text-[9px] text-[#94A3B8]">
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
                    className="group flex items-center justify-between gap-3 rounded-lg bg-[#1A1E28] px-3 py-2 transition-colors hover:bg-[#232836] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
                  >
                    <div className="min-w-0">
                      <span className="font-mono-code block text-xs font-semibold text-[#F2F1EE] group-hover:text-[#2DD4BF]">
                        {entry?.command ?? `/${skillId}`}
                      </span>
                      {entry && (
                        <span className="mt-0.5 block truncate text-[10px] text-[#94A3B8]">
                          {entry.category}
                        </span>
                      )}
                    </div>
                    <span className="font-mono-code shrink-0 text-[10px] text-[#2DD4BF]">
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

interface ConnectedStageFlowProps {
  lane: AdaptiveLane;
  selectedStageId: string;
  onSelectStage: (stageId: string) => void;
}

function ConnectedStageFlow({
  lane,
  selectedStageId,
  onSelectStage,
}: ConnectedStageFlowProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const lineRefs = useRef<(SVGPathElement | null)[]>([]);
  const offsetsRef = useRef<Record<string, { dx: number; dy: number }>>({});
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origDx: number;
    origDy: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef<string | null>(null);

  const [hasMovedAny, setHasMovedAny] = useState(false);

  const updateArrows = useCallback(() => {
    const row = rowRef.current;
    const svg = svgRef.current;
    if (!row || !svg) return;

    const w = Math.max(row.scrollWidth, lane.stages.length * 300);
    const h = Math.max(row.offsetHeight, 220);
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);

    for (let i = 0; i < lane.stages.length - 1; i++) {
      const path = lineRefs.current[i];
      if (!path) continue;
      const fromId = lane.stages[i].id;
      const toId = lane.stages[i + 1].id;
      const aEl = cardRefs.current[fromId];
      const bEl = cardRefs.current[toId];
      const aOff = offsetsRef.current[fromId] ?? { dx: 0, dy: 0 };
      const bOff = offsetsRef.current[toId] ?? { dx: 0, dy: 0 };

      let x1 = 258 + i * 304 + aOff.dx;
      let y1 = 110 + aOff.dy;
      let x2 = 304 + i * 304 + bOff.dx;
      let y2 = 110 + bOff.dy;

      if (aEl && bEl && aEl.offsetWidth > 0 && bEl.offsetWidth > 0) {
        x1 = aEl.offsetLeft + aEl.offsetWidth + aOff.dx;
        y1 = aEl.offsetTop + aEl.offsetHeight / 2 + aOff.dy;
        x2 = bEl.offsetLeft + bOff.dx - 4;
        y2 = bEl.offsetTop + bEl.offsetHeight / 2 + bOff.dy;
      }

      const midX = (x1 + x2) / 2;
      path.setAttribute("d", `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${midX.toFixed(1)} ${y1.toFixed(1)}, ${midX.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`);
    }
  }, [lane.stages]);

  useEffect(() => {
    offsetsRef.current = {};
    setHasMovedAny(false);
    for (const s of lane.stages) {
      const el = cardRefs.current[s.id];
      if (el) el.style.transform = "translate3d(0px, 0px, 0)";
    }
    const raf = window.requestAnimationFrame(updateArrows);
    window.addEventListener("resize", updateArrows);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", updateArrows);
    };
  }, [lane.id, lane.stages, updateArrows]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>, stageId: string) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const cur = offsetsRef.current[stageId] ?? { dx: 0, dy: 0 };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      id: stageId,
      startX: e.clientX,
      startY: e.clientY,
      origDx: cur.dx,
      origDy: cur.dy,
      moved: false,
    };
    suppressClickRef.current = null;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>, stageId: string) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== stageId) return;
    const rawDx = e.clientX - drag.startX;
    const rawDy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(rawDx, rawDy) >= DRAG_THRESHOLD) {
      drag.moved = true;
      setHasMovedAny(true);
    }
    if (!drag.moved) return;
    const nextDx = clamp(drag.origDx + rawDx, -MAX_DRAG_X, MAX_DRAG_X);
    const nextDy = clamp(drag.origDy + rawDy, -MAX_DRAG_Y, MAX_DRAG_Y);
    offsetsRef.current[stageId] = { dx: nextDx, dy: nextDy };
    const el = cardRefs.current[stageId];
    if (el) {
      el.style.transform = `translate3d(${nextDx.toFixed(1)}px, ${nextDy.toFixed(1)}px, 0)`;
    }
    updateArrows();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>, stageId: string) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== stageId) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (drag.moved) {
      suppressClickRef.current = stageId;
    }
    dragRef.current = null;
  };

  const handleClick = (stageId: string) => {
    if (suppressClickRef.current === stageId) {
      suppressClickRef.current = null;
      return;
    }
    onSelectStage(stageId);
  };

  const handleReset = () => {
    offsetsRef.current = {};
    setHasMovedAny(false);
    for (const s of lane.stages) {
      const el = cardRefs.current[s.id];
      if (el) el.style.transform = "translate3d(0px, 0px, 0)";
    }
    updateArrows();
  };

  return (
    <div className="rounded-2xl bg-[#0E1117] p-4 shadow-[inset_0_2px_16px_rgba(0,0,0,0.4)] md:p-6">
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <span className="hud-label inline-flex items-center gap-1.5 text-[9px] text-[#94A3B8]">
          <GripHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          Nudge cards gently to explore · Arrows follow live
        </span>
        {hasMovedAny && (
          <button
            type="button"
            onClick={handleReset}
            className="hud-label inline-flex items-center gap-1 rounded-md bg-[#1A1E28] px-2.5 py-1 text-[9px] text-[#CBD5E1] hover:text-[#F2F1EE]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset
          </button>
        )}
      </div>

      <div className="overflow-x-auto pb-4">
        <div
          ref={rowRef}
          data-testid="pipeline-diagram"
          className="relative flex min-w-max items-stretch gap-14 px-2 py-8"
        >
          {/* Connected SVG arrows exiting each card into the next */}
          <svg
            ref={svgRef}
            data-testid="pipeline-arrows"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            <defs>
              <marker
                id="wf-flow-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto"
              >
                <path d="M 0 1 L 9 5 L 0 9 z" fill="#2DD4BF" />
              </marker>
            </defs>
            {lane.stages.slice(0, -1).map((stage, i) => (
              <path
                key={`${stage.id}-arrow`}
                ref={(el) => {
                  lineRefs.current[i] = el;
                }}
                data-flow-arrow={i}
                d={`M ${258 + i * 306} 110 L ${306 + i * 306} 110`}
                fill="none"
                stroke="#2DD4BF"
                strokeOpacity="0.65"
                strokeWidth="2"
                markerEnd="url(#wf-flow-arrow)"
              />
            ))}
          </svg>

          {lane.stages.map((stage, index) => {
            const isSelected = stage.id === selectedStageId;
            const isGold = stage.goldfishGate;

            return (
              <button
                key={stage.id}
                ref={(el) => {
                  cardRefs.current[stage.id] = el;
                }}
                type="button"
                aria-pressed={isSelected}
                data-goldfish-gate={isGold ? "true" : "false"}
                onPointerDown={(e) => handlePointerDown(e, stage.id)}
                onPointerMove={(e) => handlePointerMove(e, stage.id)}
                onPointerUp={(e) => handlePointerUp(e, stage.id)}
                onClick={() => handleClick(stage.id)}
                style={{ touchAction: "none" }}
                className={`relative z-10 flex w-[250px] shrink-0 cursor-grab flex-col justify-between gap-4 rounded-xl p-5 text-left transition-colors select-none active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF] ${
                  isSelected
                    ? isGold
                      ? "bg-[#22211C] shadow-[0_12px_32px_rgba(0,0,0,0.55),inset_0_2px_0_0_#D4A037]"
                      : "bg-[#1F2430] shadow-[0_12px_32px_rgba(0,0,0,0.55),inset_0_2px_0_0_#2DD4BF]"
                    : "bg-[#14171F] shadow-[0_6px_18px_rgba(0,0,0,0.35)] hover:bg-[#1A1F2B]"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-full font-mono-code text-[11px] font-bold ${
                      isGold
                        ? "bg-[#2A261B] text-[#D4A037]"
                        : isSelected
                          ? "bg-[#2DD4BF] text-[#0B0B0C]"
                          : "bg-[#0F1218] text-[#CBD5E1]"
                    }`}
                  >
                    {formatIndex(index)}
                  </span>

                  {isGold && (
                    <span className="hud-label inline-flex items-center gap-1 rounded-full bg-[#2A261B] px-2 py-0.5 text-[9px] text-[#D4A037]">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      Goldfish Gate
                    </span>
                  )}
                </div>

                <div>
                  <span className="font-display block text-base font-bold text-[#F2F1EE]">
                    {stage.title}
                  </span>
                  <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-[#94A3B8]">
                    {stage.purpose}
                  </span>
                </div>

                <div className="flex w-full items-center justify-between gap-2 pt-2">
                  <span className="font-mono-code text-[11px] text-[#2DD4BF]">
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
      </div>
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

        <div className="bg-[#0C0E14]/90 px-6 py-10 md:px-14 md:py-12">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <HeadingTag className="font-display text-3xl font-bold text-[#F2F1EE] md:text-4xl">
                Adaptive Workflow Lanes
              </HeadingTag>
              <p className="mt-2.5 max-w-[68ch] text-base leading-relaxed text-[#94A3B8]">
                Click a lane to expand its specification. Follow the arrow-connected
                stages below in execution order.
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
              <span className="hud-label text-[#2DD4BF]">
                {lanes.length} lanes · {activeLane.stages.length} active stages
              </span>
              {embedded && (
                <Link
                  to="/workflows"
                  className="hud-label text-[#CBD5E1] hover:text-[#F2F1EE] hover:underline"
                >
                  Open full page →
                </Link>
              )}
            </div>
          </div>
        </div>

        <div className="px-6 py-8 md:px-14 md:py-10">
          {/* Compact-to-Expanded Accordion Lane Cards (borderless solid surfaces) */}
          <div
            role="tablist"
            aria-label="Adaptive Workflow Lanes"
            className="flex w-full flex-col gap-4 md:flex-row md:items-start"
          >
            {lanes.map((lane, index) => {
              const isSelected = lane.id === activeLane.id;
              const gateCount = lane.stages.filter((s) => s.goldfishGate).length;
              return (
                <div
                  key={lane.id}
                  className={`overflow-hidden rounded-2xl transition-all duration-300 ease-out ${
                    isSelected
                      ? "bg-[#191D28] shadow-[0_16px_42px_rgba(0,0,0,0.5),inset_0_2px_0_0_#2DD4BF] md:flex-[2.5]"
                      : "bg-[#14171F] opacity-80 shadow-[0_6px_18px_rgba(0,0,0,0.32)] hover:bg-[#191D28] hover:opacity-100 md:flex-1"
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    id={`${p}tab-${lane.id}`}
                    aria-selected={isSelected}
                    aria-controls={`${p}pipeline-panel`}
                    onClick={() => handleSelectLane(lane.id)}
                    className={`flex w-full flex-col justify-between gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#2DD4BF] ${
                      isSelected ? "px-5 pt-5 pb-3 md:px-6 md:pt-6" : "p-4 md:p-5"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className={`hud-label text-[10px] ${
                          isSelected ? "text-[#2DD4BF]" : "text-[#94A3B8]"
                        }`}
                      >
                        Lane {formatIndex(index)}
                      </span>
                      {isSelected ? (
                        <span className="hud-label rounded-full bg-[#0F1218] px-2.5 py-0.5 text-[9px] text-[#2DD4BF]">
                          Active Lane
                        </span>
                      ) : (
                        <span className="font-mono-code text-[10px] text-[#94A3B8]">
                          {lane.stages.length} stg
                        </span>
                      )}
                    </div>

                    <div>
                      <span
                        className={`font-display block font-bold text-[#F2F1EE] ${
                          isSelected ? "text-xl md:text-2xl" : "text-base md:text-lg"
                        }`}
                      >
                        {lane.name}
                      </span>
                      <span
                        className={`mt-1 block text-[#94A3B8] ${
                          isSelected ? "text-sm" : "text-xs"
                        }`}
                      >
                        {lane.typicalEffort}
                      </span>
                    </div>

                    {!isSelected && (
                      <div className="mt-1 flex items-center justify-between pt-2 font-mono-code text-[10px] text-[#94A3B8]">
                        <span>{gateCount} gate{gateCount === 1 ? "" : "s"}</span>
                        <span className="text-[#2DD4BF]">Expand →</span>
                      </div>
                    )}
                  </button>

                  {isSelected && <LaneOverviewGrid key={lane.id} lane={lane} />}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 02 / Pipeline */}
      <section id={embedded ? "home-pipeline" : "pipeline"} className="bg-transparent">
        {!embedded && (
          <SectionEyebrow
            number="02"
            title="Pipeline"
            meta={`${activeLane.name} · Follow arrows left to right`}
          />
        )}

        <div
          id={`${p}pipeline-panel`}
          role="tabpanel"
          aria-labelledby={`${p}tab-${activeLane.id}`}
          className="px-6 py-8 md:px-14 md:py-10"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="font-mono-code text-xs text-[#CBD5E1]">
              Execution flow for{" "}
              <span className="font-semibold text-[#F2F1EE]">{activeLane.name}</span>
            </p>
            <div className="flex items-center gap-4">
              <span className="hud-label inline-flex items-center gap-1.5 text-[10px] text-[#D4A037]">
                <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full bg-[#D4A037]" />
                Goldfish Gate
              </span>
              <span className="hud-label inline-flex items-center gap-1.5 text-[10px] text-[#2DD4BF]">
                <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full bg-[#2DD4BF]" />
                Standard stage
              </span>
            </div>
          </div>

          <ConnectedStageFlow
            lane={activeLane}
            selectedStageId={activeStage?.id ?? ""}
            onSelectStage={setSelectedStageId}
          />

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

        <div className="px-6 py-8 md:px-14 md:py-10">
          <div className="grid w-full grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="flex flex-col justify-between gap-5 rounded-2xl bg-[#14171F] p-7 shadow-[0_6px_24px_rgba(0,0,0,0.38)] md:p-9 lg:col-span-2">
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2.5">
                  <RefreshCw className="h-5 w-5 text-[#2DD4BF]" aria-hidden="true" />
                  <h2 className="font-display text-2xl font-bold text-[#F2F1EE]">
                    Stay in the Smart Zone between stages
                  </h2>
                </div>
                <p className="max-w-[68ch] text-sm leading-relaxed text-[#CBD5E1]">
                  Each stage handoff resets reasoning into a fresh Subagent context window
                  below the ~40% <span className="text-[#2DD4BF]">Smart Zone</span>{" "}
                  threshold, keeping instructions sharp and preventing drift into the{" "}
                  <span className="text-[#E06C75]">Dumb Zone</span>. During long interactive
                  sessions, run{" "}
                  <code className="font-mono-code rounded bg-[#0F1218] px-1.5 py-0.5 text-[#F2F1EE]">
                    /compact
                  </code>{" "}
                  at phase boundaries to summarize history before context noise builds up.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/#performance"
                  className="hud-label inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#F2F1EE] px-4 py-2.5 font-semibold text-[#0B0B0C] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  View performance charts
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </Link>
                <Link
                  to="/guide"
                  className="hud-label inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#1E222E] px-4 py-2.5 text-[#F2F1EE] transition-colors hover:bg-[#262B3A]"
                >
                  Start Beginner Guide
                </Link>
              </div>
            </div>

            <div className="flex flex-col gap-4">
              <div className="flex flex-1 flex-col justify-center gap-1.5 rounded-xl bg-[#14171F] p-5 shadow-[0_6px_18px_rgba(0,0,0,0.32)]">
                <span className="hud-label text-[10px] text-[#2DD4BF]">
                  Fresh-window resets
                </span>
                <p className="text-xs leading-relaxed text-[#CBD5E1]">
                  Every dispatched Subagent begins with a clean context, bounded Skill
                  roster, and explicit read/write tool permissions.
                </p>
              </div>
              <div className="flex flex-1 flex-col justify-center gap-1.5 rounded-xl bg-[#14171F] p-5 shadow-[0_6px_18px_rgba(0,0,0,0.32)]">
                <span className="hud-label text-[10px] text-[#CBD5E1]">
                  Compaction habit
                </span>
                <p className="text-xs leading-relaxed text-[#CBD5E1]">
                  Pair <code className="font-mono-code text-[#F2F1EE]">/compact</code> with{" "}
                  <code className="font-mono-code text-[#F2F1EE]">/handoff</code> whenever
                  switching tasks or sessions mid-phase.
                </p>
              </div>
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
