import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";
import {
  catalog,
  lanes,
  type AdaptiveLane,
} from "../lib/catalog";

const WORKFLOW_SECTIONS = [
  { id: "lanes", number: "01", label: "Lanes" },
  { id: "pipeline", number: "02", label: "Pipeline" },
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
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

  const [cols, setCols] = useState<number>(() => Math.min(3, Math.max(1, lane.stages.length)));
  const [hasMovedAny, setHasMovedAny] = useState(false);

  const measureCols = useCallback(() => {
    const el = containerRef.current;
    const width = el?.clientWidth ?? 0;
    const CARD_MIN_W = 240;
    const COL_GAP = 48;
    const nextCols =
      width > 0
        ? Math.max(
            1,
            Math.min(lane.stages.length, Math.floor((width + COL_GAP) / (CARD_MIN_W + COL_GAP)))
          )
        : Math.min(3, Math.max(1, lane.stages.length));
    setCols((prev) => (prev === nextCols ? prev : nextCols));
  }, [lane.stages.length]);

  useEffect(() => {
    measureCols();
    window.addEventListener("resize", measureCols);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function" && containerRef.current) {
      ro = new ResizeObserver(measureCols);
      ro.observe(containerRef.current);
    }
    return () => {
      window.removeEventListener("resize", measureCols);
      ro?.disconnect();
    };
  }, [measureCols]);

  const computeArrowPath = useCallback(
    (index: number) => {
      const rowA = Math.floor(index / cols);
      const posA = index % cols;
      const colA = rowA % 2 === 1 ? cols - 1 - posA : posA;

      const rowB = Math.floor((index + 1) / cols);
      const posB = (index + 1) % cols;
      const colB = rowB % 2 === 1 ? cols - 1 - posB : posB;

      const fromId = lane.stages[index].id;
      const toId = lane.stages[index + 1].id;
      const aEl = cardRefs.current[fromId];
      const bEl = cardRefs.current[toId];
      const aOff = offsetsRef.current[fromId] ?? { dx: 0, dy: 0 };
      const bOff = offsetsRef.current[toId] ?? { dx: 0, dy: 0 };

      const fbW = 250;
      const fbH = 160;
      const fbGapX = 48;
      const fbGapY = 56;

      const hasDom = Boolean(aEl && bEl && aEl.offsetWidth > 0 && bEl.offsetWidth > 0);
      const aW = hasDom ? aEl!.offsetWidth : fbW;
      const aH = hasDom ? aEl!.offsetHeight : fbH;
      const aLeft = (hasDom ? aEl!.offsetLeft : colA * (fbW + fbGapX)) + aOff.dx;
      const aTop = (hasDom ? aEl!.offsetTop : rowA * (fbH + fbGapY)) + aOff.dy;

      const bW = hasDom ? bEl!.offsetWidth : fbW;
      const bH = hasDom ? bEl!.offsetHeight : fbH;
      const bLeft = (hasDom ? bEl!.offsetLeft : colB * (fbW + fbGapX)) + bOff.dx;
      const bTop = (hasDom ? bEl!.offsetTop : rowB * (fbH + fbGapY)) + bOff.dy;

      if (rowB === rowA + 1) {
        const x1 = aLeft + aW / 2;
        const y1 = aTop + aH;
        const x2 = bLeft + bW / 2;
        const y2 = bTop - 4;
        const turnDir = rowA % 2 === 0 ? 1 : -1;
        const ctrlX = (x1 + x2) / 2 + turnDir * 24;
        const midY = (y1 + y2) / 2;
        return {
          direction: "turn" as const,
          d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${ctrlX.toFixed(1)} ${midY.toFixed(1)}, ${ctrlX.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        };
      }

      if (rowA % 2 === 1) {
        const x1 = aLeft;
        const y1 = aTop + aH / 2;
        const x2 = bLeft + bW + 4;
        const y2 = bTop + bH / 2;
        const midX = (x1 + x2) / 2;
        return {
          direction: "rtl" as const,
          d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${midX.toFixed(1)} ${y1.toFixed(1)}, ${midX.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        };
      }

      const x1 = aLeft + aW;
      const y1 = aTop + aH / 2;
      const x2 = bLeft - 4;
      const y2 = bTop + bH / 2;
      const midX = (x1 + x2) / 2;
      return {
        direction: "ltr" as const,
        d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${midX.toFixed(1)} ${y1.toFixed(1)}, ${midX.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      };
    },
    [cols, lane.stages]
  );

  const updateArrows = useCallback(() => {
    const row = rowRef.current;
    const svg = svgRef.current;
    if (!row || !svg) return;

    const totalRows = Math.max(1, Math.ceil(lane.stages.length / cols));
    const w = row.offsetWidth > 0 ? row.offsetWidth : cols * 300;
    const h = row.offsetHeight > 0 ? row.offsetHeight : totalRows * 240;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);

    for (let i = 0; i < lane.stages.length - 1; i++) {
      const path = lineRefs.current[i];
      if (!path) continue;
      const { d, direction } = computeArrowPath(i);
      path.setAttribute("d", d);
      path.setAttribute("data-flow-direction", direction);
    }
  }, [cols, computeArrowPath, lane.stages.length]);

  useEffect(() => {
    offsetsRef.current = {};
    setHasMovedAny(false);
    for (const s of lane.stages) {
      const el = cardRefs.current[s.id];
      if (el) el.style.transform = "translate3d(0px, 0px, 0)";
    }
    const raf = window.requestAnimationFrame(updateArrows);
    window.addEventListener("resize", updateArrows);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function" && rowRef.current) {
      ro = new ResizeObserver(updateArrows);
      ro.observe(rowRef.current);
    }
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", updateArrows);
      ro?.disconnect();
    };
  }, [cols, lane.id, lane.stages, updateArrows]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(updateArrows);
    return () => window.cancelAnimationFrame(raf);
  }, [selectedStageId, updateArrows]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, stageId: string) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if ((e.target as HTMLElement | null)?.closest("a")) return;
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

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>, stageId: string) => {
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

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>, stageId: string) => {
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
      {hasMovedAny && (
        <div className="mb-2 flex items-center justify-end px-1">
          <button
            type="button"
            onClick={handleReset}
            className="hud-label inline-flex items-center gap-1 rounded-md bg-[#1A1E28] px-2.5 py-1 text-[9px] text-[#CBD5E1] hover:text-[#F2F1EE]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset
          </button>
        </div>
      )}

      <div ref={containerRef} className="w-full pb-2">
        <div
          ref={rowRef}
          data-testid="pipeline-diagram"
          data-flow-layout="serpentine"
          data-flow-cols={cols}
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            columnGap: "48px",
            rowGap: "56px",
          }}
          className="relative grid w-full px-2 py-6"
        >
          {/* Connected SVG serpentine arrows (LTR, RTL, and row U-turns) */}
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
            {lane.stages.slice(0, -1).map((stage, i) => {
              const { d, direction } = computeArrowPath(i);
              return (
                <path
                  key={`${stage.id}-arrow`}
                  ref={(el) => {
                    lineRefs.current[i] = el;
                  }}
                  data-flow-arrow={i}
                  data-flow-direction={direction}
                  d={d}
                  fill="none"
                  stroke="#2DD4BF"
                  strokeOpacity="0.65"
                  strokeWidth="2"
                  markerEnd="url(#wf-flow-arrow)"
                />
              );
            })}
          </svg>

          {lane.stages.map((stage, index) => {
            const isSelected = stage.id === selectedStageId;
            const isGold = stage.goldfishGate;
            const row = Math.floor(index / cols);
            const posInRow = index % cols;
            const isReversed = row % 2 === 1;
            const visCol = isReversed ? cols - 1 - posInRow : posInRow;

            return (
              <div
                key={stage.id}
                ref={(el) => {
                  cardRefs.current[stage.id] = el;
                }}
                role="group"
                aria-label={`Stage ${formatIndex(index)}: ${stage.title}`}
                onPointerDown={(e) => handlePointerDown(e, stage.id)}
                onPointerMove={(e) => handlePointerMove(e, stage.id)}
                onPointerUp={(e) => handlePointerUp(e, stage.id)}
                style={{
                  touchAction: "none",
                  gridRow: row + 1,
                  gridColumn: visCol + 1,
                }}
                className={`relative z-10 flex w-full min-w-0 cursor-grab flex-col justify-between gap-4 rounded-xl p-5 text-left transition-colors select-none active:cursor-grabbing ${
                  isSelected
                    ? isGold
                      ? "bg-[#22211C] shadow-[0_12px_32px_rgba(0,0,0,0.55),inset_0_2px_0_0_#D4A037]"
                      : "bg-[#1F2430] shadow-[0_12px_32px_rgba(0,0,0,0.55),inset_0_2px_0_0_#2DD4BF]"
                    : "bg-[#14171F] shadow-[0_6px_18px_rgba(0,0,0,0.35)] hover:bg-[#1A1F2B]"
                }`}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  data-goldfish-gate={isGold ? "true" : "false"}
                  onClick={() => handleClick(stage.id)}
                  className="flex flex-col gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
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
                </button>

                <div className="flex flex-col gap-2.5 border-t border-white/5 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    {stage.assignedSubagent ? (
                      <Link
                        to={`/agents/${stage.assignedSubagent}`}
                        className="font-mono-code truncate text-[11px] font-semibold text-[#2DD4BF] hover:underline"
                      >
                        {stage.assignedSubagent}
                      </Link>
                    ) : (
                      <span className="font-mono-code text-[11px] text-[#94A3B8]">
                        Direct / Orchestrator
                      </span>
                    )}
                    <span className="font-mono-code shrink-0 text-[10px] text-[#94A3B8]">
                      {stage.skills.length} skill{stage.skills.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  {stage.skills.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {stage.skills.map((skillId) => {
                        const entry = catalog.skills.find((s) => s.id === skillId);
                        return (
                          <Link
                            key={skillId}
                            to={`/catalog?tab=skills#${skillId}`}
                            className="font-mono-code rounded-md bg-[#0F1218] px-2 py-0.5 text-[10px] text-[#CBD5E1] transition-colors hover:text-[#2DD4BF]"
                          >
                            {entry?.command ?? `/${skillId}`}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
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

  const activeStage =
    activeLane.stages.find((stage) => stage.id === selectedStageId) ?? activeLane.stages[0];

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

        <div className="bg-[#0C0E14]/90 px-6 py-10 md:px-14 md:py-12 lg:pr-72">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <HeadingTag className="font-display text-3xl font-bold text-[#F2F1EE] md:text-4xl">
                Adaptive Workflow Lanes
              </HeadingTag>
              <p className="mt-2.5 max-w-[68ch] text-base leading-relaxed text-[#94A3B8]">
                Select the lane that matches your task scope, clarity, and risk.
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
            meta={`${activeLane.name} · ${activeLane.stages.length} ordered stages`}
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

          {/* Compact Smart Zone / /compact note */}
          <div
            id={embedded ? "home-smart-zone" : "smart-zone"}
            data-testid="smart-zone-section"
            className="mt-4 flex flex-col gap-2 rounded-xl bg-[#14171F] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5 sm:items-center">
              <RefreshCw
                className="mt-0.5 h-4 w-4 shrink-0 text-[#2DD4BF] sm:mt-0"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed text-[#CBD5E1]">
                <span className="font-semibold text-[#F2F1EE]">Smart Zone:</span> Each
                stage runs in a fresh Subagent window (&lt;40% context). Run{" "}
                <code className="font-mono-code rounded bg-[#0F1218] px-1.5 py-0.5 text-[#F2F1EE]">
                  /compact
                </code>{" "}
                between phases to summarize history and compress the session before
                context noise builds up.
              </p>
            </div>
            <Link
              to="/#performance"
              className="hud-label shrink-0 whitespace-nowrap text-[10px] text-[#2DD4BF] hover:underline"
            >
              Performance curves →
            </Link>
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
