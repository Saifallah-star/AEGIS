import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Check,
  Copy,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { catalog, lanes } from "../lib/catalog";
import { useClipboard } from "../lib/useClipboard";

export type GraphFilter =
  | "all"
  | "concepts"
  | "fast-lane"
  | "standard-lane"
  | "full-aegis-lane";

type NodeKind = "hub" | "concept" | "step";

export interface GuideNode {
  id: string;
  label: string;
  shortTag?: string;
  kind: NodeKind;
  groups: GraphFilter[];
  color: string;
  radius: number;
  x: number;
  y: number;
  title: string;
  summary: string;
  analogy?: string;
  commands?: string[];
  subagentId?: string;
  subagentLabel?: string;
  goldfishGate?: boolean;
  prompt?: string;
  outcome?: string;
  linkTo?: string;
  linkLabel?: string;
}

export interface GuideEdge {
  id: string;
  from: string;
  to: string;
  directed?: boolean;
  groups: GraphFilter[];
}

const VIEW_W = 960;
const VIEW_H = 540;
const DRAG_THRESHOLD = 5;

const FILTER_OPTIONS: Array<{ id: GraphFilter; label: string; dot?: string }> = [
  { id: "all", label: "All" },
  { id: "concepts", label: "Core Concepts", dot: "#E2E8F0" },
  { id: "fast-lane", label: "Fast Lane", dot: "#1F9D8B" },
  { id: "standard-lane", label: "Standard Lane", dot: "#D4A037" },
  { id: "full-aegis-lane", label: "Full AEGIS Lane", dot: "#60A5FA" },
];

function buildGraphData(): { nodes: GuideNode[]; edges: GuideEdge[] } {
  const nodes: GuideNode[] = [
    // Hub
    {
      id: "aegis",
      label: "AEGIS",
      shortTag: "Start Here",
      kind: "hub",
      groups: ["concepts", "fast-lane", "standard-lane", "full-aegis-lane"],
      color: "#F2F1EE",
      radius: 26,
      x: 195,
      y: 270,
      title: "AEGIS Knowledge Graph",
      summary: `AEGIS organizes ${catalog.totals.skillCount} reusable Skills, ${catalog.totals.subagentCount} isolated Subagents, and ${lanes.length} Adaptive Workflow Lanes so coding agents stay sharp instead of drowning in one huge chat.`,
      analogy: "Think of this map like an Obsidian graph: click any circle to read only that node, drag nodes around, or follow the Next Step links along any path.",
      linkTo: "/catalog",
      linkLabel: "Browse full catalog",
    },

    // Core concepts orbiting the hub
    {
      id: "skill",
      label: "Skill",
      shortTag: "Playbook",
      kind: "concept",
      groups: ["concepts"],
      color: "#1F9D8B",
      radius: 17,
      x: 105,
      y: 120,
      title: "Skill · The Playbook",
      summary: `A reusable markdown procedure invoked by slash command (${catalog.totals.skillCount} shipped) that governs one engineering discipline without loading its full body until needed.`,
      analogy: "A laminated checklist kept in a binder until a specific job calls for it.",
      commands: ["/tdd", "/code-review", "/pr"],
      linkTo: "/catalog?tab=skills",
      linkLabel: "Inspect all skills",
    },
    {
      id: "subagent",
      label: "Subagent",
      shortTag: "Specialist",
      kind: "concept",
      groups: ["concepts"],
      color: "#D4A037",
      radius: 17,
      x: 280,
      y: 105,
      title: "Subagent · The Specialist",
      summary: `An isolated autonomous agent persona (${catalog.totals.subagentCount} shipped) with a fresh context window, bounded skill roster, and explicit read or write tool permissions.`,
      analogy: "Calling in a specialist with a clean desk instead of crowding every task onto one messy whiteboard.",
      linkTo: "/catalog?tab=agents",
      linkLabel: "Inspect subagents",
    },
    {
      id: "lanes",
      label: "Workflow Lanes",
      shortTag: "The Route",
      kind: "concept",
      groups: ["concepts"],
      color: "#60A5FA",
      radius: 17,
      x: 92,
      y: 410,
      title: "Adaptive Workflow Lanes · The Route",
      summary: `Three right-sized delivery paths—Fast Lane, Standard Lane, and Full AEGIS Lane—selected to match task scope, clarity, and risk.`,
      analogy: "Choosing a bike path for a quick errand, city streets for a feature, or a mapped expedition for an epic.",
      linkTo: "/workflows",
      linkLabel: "Explore lanes",
    },
    {
      id: "index",
      label: "Token Index",
      shortTag: `~${catalog.totals.indexTokenTotal}`,
      kind: "concept",
      groups: ["concepts"],
      color: "#94A3B8",
      radius: 15,
      x: 235,
      y: 455,
      title: "Progressive Disclosure Index",
      summary: `At session start, the agent reads only a lightweight metadata catalog (~${catalog.totals.indexTokenTotal.toLocaleString()} tokens) instead of loading all full Skill bodies (~${catalog.totals.fullBodyTokenTotal.toLocaleString()} tokens). Full instructions load only when you invoke a slash command.`,
      analogy: "Reading the table of contents first and only opening the chapter you actually need.",
    },
    {
      id: "gate",
      label: "Goldfish Gate",
      shortTag: "Anti-Bias",
      kind: "concept",
      groups: ["concepts", "fast-lane", "standard-lane", "full-aegis-lane"],
      color: "#D4A037",
      radius: 16,
      x: 345,
      y: 350,
      title: "Smart Zone & Goldfish Gate",
      summary: "Below ~40% context utilization (the Smart Zone), reasoning stays sharp; past it (the Dumb Zone), noise degrades fidelity. A Goldfish Gate dispatches a fresh zero-context reviewer so confirmation bias never sneaks past review.",
      analogy: "Having a colleague who wasn't in the brainstorming meeting read your final draft cold.",
    },

    // Fast Lane (Small Bug Fix) — top track
    {
      id: "fast-diag",
      label: "/diagnosing-bugs",
      shortTag: "Fast 01",
      kind: "step",
      groups: ["fast-lane"],
      color: "#1F9D8B",
      radius: 15,
      x: 470,
      y: 105,
      title: "Small Bug · Isolate Root Cause",
      summary: "Reproduce the defect with a failing test first, isolate the exact root cause, and apply the smallest coherent fix.",
      commands: ["/diagnosing-bugs"],
      subagentId: "debugger",
      subagentLabel: "debugger",
      prompt: "/diagnosing-bugs Empty search queries throw a TypeError in the filter helper. Write a failing reproduction test, isolate the root cause, and apply the smallest fix.",
      outcome: "Failing regression test turns green, root cause is documented, and the diff touches only the target module and its test.",
      linkTo: "/workflows?lane=fast-lane",
      linkLabel: "View Fast Lane",
    },
    {
      id: "fast-review",
      label: "/code-review",
      shortTag: "Fast 02 · Gate",
      kind: "step",
      groups: ["fast-lane"],
      color: "#D4A037",
      radius: 15,
      x: 685,
      y: 105,
      title: "Two-Axis Code Review",
      summary: "Run an independent zero-context review across both axes: Standards & Security plus Spec & AST Drift.",
      commands: ["/code-review"],
      subagentId: "reviewer",
      subagentLabel: "reviewer",
      goldfishGate: true,
      prompt: "/code-review Review the current diff on both axes (Standards & Security plus Spec & AST Drift) with zero authoring context.",
      outcome: "Fresh reviewer writes a report under docs/reviews/ with verdict APPROVE and zero Critical or High findings.",
    },
    {
      id: "fast-pr",
      label: "/pr",
      shortTag: "Fast 03",
      kind: "step",
      groups: ["fast-lane"],
      color: "#1F9D8B",
      radius: 14,
      x: 865,
      y: 105,
      title: "Visual Blast-Radius PR",
      summary: "Summarize root cause, exact test commands/results, and whether the change is a one-way or two-way door.",
      commands: ["/pr"],
      subagentId: "implementer",
      subagentLabel: "implementer",
      prompt: "/pr Draft the PR description with the root cause, verification command results, and a one-way vs. two-way door risk call.",
      outcome: "Reviewers get a concise PR body containing exact test pass counts, changed files, and rollback clarity.",
    },

    // Standard Lane (Scoped Feature) — middle track
    {
      id: "std-grill",
      label: "/grill-with-docs",
      shortTag: "Std 01",
      kind: "step",
      groups: ["standard-lane", "full-aegis-lane"],
      color: "#D4A037",
      radius: 15,
      x: 430,
      y: 265,
      title: "Settle Design & Vocabulary",
      summary: "Resolve open edge cases one round at a time and capture shared terms and decisions in GLOSSARY.md / ADRs.",
      commands: ["/grill-with-docs"],
      subagentId: "architect",
      subagentLabel: "architect",
      prompt: "/grill-with-docs Add a keyboard-accessible command filter to the catalog page. Grill me on edge cases and update GLOSSARY.md or ADRs inline.",
      outcome: "Open design decisions are resolved cleanly and shared terms are captured in GLOSSARY.md.",
      linkTo: "/workflows?lane=standard-lane",
      linkLabel: "View Standard Lane",
    },
    {
      id: "std-spec",
      label: "/to-spec",
      shortTag: "Std 02",
      kind: "step",
      groups: ["standard-lane", "full-aegis-lane"],
      color: "#D4A037",
      radius: 14,
      x: 560,
      y: 265,
      title: "Write Living Spec",
      summary: "Capture settled requirements, module seams, and acceptance criteria into a concise spec document.",
      commands: ["/to-spec"],
      subagentId: "architect",
      subagentLabel: "architect",
      prompt: "/to-spec Write docs/designs/catalog-filter.md from our settled decisions with public seams and acceptance criteria.",
      outcome: "Actionable spec saved under docs/designs/ ready for cold review.",
    },
    {
      id: "std-gate",
      label: "/spec-review",
      shortTag: "Std 03 · Gate",
      kind: "step",
      groups: ["standard-lane", "full-aegis-lane"],
      color: "#D4A037",
      radius: 16,
      x: 690,
      y: 265,
      title: "Spec Goldfish Gate",
      summary: "Audit the spec with zero authoring context (Google EGM when installed, or built-in reviewer fallback).",
      commands: ["/spec-review"],
      subagentId: "reviewer",
      subagentLabel: "reviewer",
      goldfishGate: true,
      prompt: "/spec-review Run a Goldfish Gate audit on docs/designs/catalog-filter.md with zero authoring context.",
      outcome: "Living spec clears cold review with zero [BLOCKER] and zero [MAJOR] findings.",
    },
    {
      id: "std-impl",
      label: "/implement",
      shortTag: "Std 04",
      kind: "step",
      groups: ["standard-lane"],
      color: "#D4A037",
      radius: 14,
      x: 825,
      y: 225,
      title: "Red–Green–Refactor Build",
      summary: "Build across the agreed public seams test-first and keep the diff tightly scoped.",
      commands: ["/implement"],
      subagentId: "implementer",
      subagentLabel: "implementer",
      prompt: "/implement Build docs/designs/catalog-filter.md using TDD across the agreed public seams and verify all targeted tests pass.",
      outcome: "Behavioral tests fail first, pass with the smallest coherent code, and all acceptance criteria are verified.",
    },
    {
      id: "std-pr",
      label: "/code-review → /pr",
      shortTag: "Std 05 · Gate",
      kind: "step",
      groups: ["standard-lane"],
      color: "#D4A037",
      radius: 15,
      x: 870,
      y: 325,
      title: "Review & Open PR",
      summary: "Run a two-axis zero-context review and open a structured PR linking spec traceability and test evidence.",
      commands: ["/code-review", "/pr"],
      subagentId: "reviewer",
      subagentLabel: "reviewer → implementer",
      goldfishGate: true,
      prompt: "/code-review Audit the implementation diff against docs/designs/catalog-filter.md, then draft the PR body with /pr.",
      outcome: "Merge-ready pull request with verdict APPROVE, spec traceability, and complete test proof.",
    },

    // Full AEGIS Lane (Epic / High Risk) — bottom track
    {
      id: "full-wayfinder",
      label: "/wayfinder",
      shortTag: "Full Entry",
      kind: "step",
      groups: ["full-aegis-lane"],
      color: "#60A5FA",
      radius: 14,
      x: 430,
      y: 435,
      title: "Map Multi-Session Initiative",
      summary: "Chart open unknowns and decision dependencies before committing to a spec for large or ambiguous epics.",
      commands: ["/wayfinder"],
      subagentId: "architect",
      subagentLabel: "architect",
      prompt: "/wayfinder Map open decisions and dependencies for this multi-module initiative before we lock the spec.",
      outcome: "Shared map of decision tickets ready to drive /grill-with-docs.",
      linkTo: "/workflows?lane=full-aegis-lane",
      linkLabel: "View Full AEGIS Lane",
    },
    {
      id: "full-tickets",
      label: "/to-tickets",
      shortTag: "Full 04",
      kind: "step",
      groups: ["full-aegis-lane"],
      color: "#60A5FA",
      radius: 14,
      x: 590,
      y: 455,
      title: "Decompose into Tickets",
      summary: "Split the approved spec into vertical-slice tickets with explicit blocked-by edges so each Subagent stays in the Smart Zone.",
      commands: ["/to-tickets"],
      subagentId: "architect",
      subagentLabel: "architect",
      prompt: "/to-tickets Decompose the reviewed spec into vertical-slice tickets with dependency edges.",
      outcome: "Dependency-ordered ticket graph ready for parallel TDD execution.",
    },
    {
      id: "full-impl",
      label: "/implement-spec",
      shortTag: "Full 05",
      kind: "step",
      groups: ["full-aegis-lane"],
      color: "#60A5FA",
      radius: 15,
      x: 745,
      y: 455,
      title: "Execute Spec Graph",
      summary: "Dispatch fresh isolated Subagents per unblocked ticket with red-green-refactor TDD, then integrate and review.",
      commands: ["/implement-spec"],
      subagentId: "implementer",
      subagentLabel: "implementer",
      prompt: "/implement-spec Execute the unblocked tickets on an integration branch with isolated Subagents and finish with /code-review.",
      outcome: "All tickets built, verified, and reviewed cleanly on the integration branch.",
    },
    {
      id: "full-drift",
      label: "/drift-audit",
      shortTag: "Full 06 · Gate",
      kind: "step",
      groups: ["full-aegis-lane"],
      color: "#60A5FA",
      radius: 15,
      x: 880,
      y: 455,
      title: "Post-Merge Drift Audit",
      summary: "Check merged code against living specs and ADRs to catch silent architectural drift.",
      commands: ["/drift-audit"],
      subagentId: "reviewer",
      subagentLabel: "reviewer",
      goldfishGate: true,
      prompt: "/drift-audit Audit shipped code against docs/designs/ and docs/adr/ invariants to catch architectural drift.",
      outcome: "Confirmed alignment between shipped code, glossary, specs, and ADRs.",
    },
  ];

  const edges: GuideEdge[] = [
    // Hub to core concepts
    { id: "e-a-skill", from: "aegis", to: "skill", groups: ["concepts"] },
    { id: "e-a-subagent", from: "aegis", to: "subagent", groups: ["concepts"] },
    { id: "e-a-lanes", from: "aegis", to: "lanes", groups: ["concepts"] },
    { id: "e-a-index", from: "aegis", to: "index", groups: ["concepts"] },
    { id: "e-a-gate", from: "aegis", to: "gate", groups: ["concepts"] },
    { id: "e-skill-index", from: "skill", to: "index", groups: ["concepts"] },
    { id: "e-sub-gate", from: "subagent", to: "gate", groups: ["concepts"] },

    // Fast Lane track
    { id: "e-hub-fast", from: "aegis", to: "fast-diag", directed: true, groups: ["fast-lane"] },
    { id: "e-fast-1", from: "fast-diag", to: "fast-review", directed: true, groups: ["fast-lane"] },
    { id: "e-fast-2", from: "fast-review", to: "fast-pr", directed: true, groups: ["fast-lane"] },
    { id: "e-gate-fast", from: "gate", to: "fast-review", groups: ["fast-lane"] },

    // Standard Lane track
    { id: "e-hub-std", from: "aegis", to: "std-grill", directed: true, groups: ["standard-lane"] },
    { id: "e-std-1", from: "std-grill", to: "std-spec", directed: true, groups: ["standard-lane", "full-aegis-lane"] },
    { id: "e-std-2", from: "std-spec", to: "std-gate", directed: true, groups: ["standard-lane", "full-aegis-lane"] },
    { id: "e-std-3", from: "std-gate", to: "std-impl", directed: true, groups: ["standard-lane"] },
    { id: "e-std-4", from: "std-impl", to: "std-pr", directed: true, groups: ["standard-lane"] },
    { id: "e-gate-std", from: "gate", to: "std-gate", groups: ["standard-lane", "full-aegis-lane"] },

    // Full AEGIS Lane track
    { id: "e-hub-full", from: "aegis", to: "full-wayfinder", directed: true, groups: ["full-aegis-lane"] },
    { id: "e-full-entry", from: "full-wayfinder", to: "std-grill", directed: true, groups: ["full-aegis-lane"] },
    { id: "e-full-1", from: "std-gate", to: "full-tickets", directed: true, groups: ["full-aegis-lane"] },
    { id: "e-full-2", from: "full-tickets", to: "full-impl", directed: true, groups: ["full-aegis-lane"] },
    { id: "e-full-3", from: "full-impl", to: "full-drift", directed: true, groups: ["full-aegis-lane"] },
  ];

  return { nodes, edges };
}

interface ObsidianGuideGraphProps {
  activeFilter?: GraphFilter;
  onFilterChange?: (filter: GraphFilter) => void;
}

export function ObsidianGuideGraph({
  activeFilter,
  onFilterChange,
}: ObsidianGuideGraphProps) {
  const { nodes, edges } = useMemo(() => buildGraphData(), []);
  const { copiedKey, fallbackKey, copy } = useClipboard(2000);
  const promptRef = useRef<HTMLPreElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [internalFilter, setInternalFilter] = useState<GraphFilter>("all");
  const filter = activeFilter ?? internalFilter;
  const setFilter = (next: GraphFilter) => {
    setInternalFilter(next);
    onFilterChange?.(next);
  };

  const [selectedId, setSelectedId] = useState<string>("aegis");
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // Ref-backed coordinates for silky 60fps floating + dragging with zero re-renders
  const posRef = useRef<Record<string, { x: number; y: number; ox: number; oy: number; phase: number }>>({});
  const nodeGroupRefs = useRef<Record<string, SVGGElement | null>>({});
  const edgeLineRefs = useRef<Record<string, SVGLineElement | null>>({});
  const dragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef<string | null>(null);

  // Initialize coordinates once
  if (Object.keys(posRef.current).length === 0) {
    nodes.forEach((n, i) => {
      posRef.current[n.id] = { x: n.x, y: n.y, ox: n.x, oy: n.y, phase: i * 0.85 };
    });
  }

  const paintGraphPositions = () => {
    for (const node of nodes) {
      const g = nodeGroupRefs.current[node.id];
      const p = posRef.current[node.id];
      if (g && p) {
        g.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
      }
    }
    for (const edge of edges) {
      const line = edgeLineRefs.current[edge.id];
      const a = posRef.current[edge.from];
      const b = posRef.current[edge.to];
      if (line && a && b) {
        line.setAttribute("x1", a.x.toFixed(1));
        line.setAttribute("y1", a.y.toFixed(1));
        line.setAttribute("x2", b.x.toFixed(1));
        line.setAttribute("y2", b.y.toFixed(1));
      }
    }
  };

  // Gentle Obsidian-like ambient float (pauses offscreen and under reduced motion)
  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let rafId: number | null = null;
    let inView = true;
    const startTs = performance.now();

    const tick = (ts: number) => {
      rafId = null;
      if (!inView || document.hidden) return;
      const t = (ts - startTs) / 1000;
      for (const node of nodes) {
        if (dragRef.current?.id === node.id) continue;
        const p = posRef.current[node.id];
        if (!p) continue;
        const amp = node.kind === "hub" ? 2.5 : 4.2;
        p.x = p.ox + Math.sin(t * 0.55 + p.phase) * amp;
        p.y = p.oy + Math.cos(t * 0.48 + p.phase * 1.3) * amp;
      }
      paintGraphPositions();
      rafId = window.requestAnimationFrame(tick);
    };

    const start = () => {
      if (rafId === null && inView && !document.hidden) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    const stop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === "function" && wrapperRef.current) {
      io = new IntersectionObserver(
        (entries) => {
          inView = entries.some((entry) => entry.isIntersecting);
          if (inView) start();
          else stop();
        },
        { threshold: 0.05 }
      );
      io.observe(wrapperRef.current);
    }

    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };
    document.addEventListener("visibilitychange", onVisibility);

    start();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      io?.disconnect();
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // Filter strictly REMOVES non-matching nodes and edges (except hub)
  const visibleNodes = useMemo(() => {
    if (filter === "all") return nodes;
    return nodes.filter((n) => n.kind === "hub" || n.groups.includes(filter));
  }, [filter, nodes]);

  const visibleNodeIds = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes]
  );

  const visibleEdges = useMemo(() => {
    return edges.filter((edge) => {
      const endpointsVisible =
        visibleNodeIds.has(edge.from) && visibleNodeIds.has(edge.to);
      if (!endpointsVisible) return false;
      return filter === "all" || edge.groups.includes(filter);
    });
  }, [edges, filter, visibleNodeIds]);

  // Ensure selected node is always currently visible
  useEffect(() => {
    if (!visibleNodeIds.has(selectedId)) {
      const fallback = visibleNodes.find((n) => n.kind !== "hub") ?? visibleNodes[0];
      if (fallback) setSelectedId(fallback.id);
    }
  }, [selectedId, visibleNodeIds, visibleNodes]);

  const selectedNode =
    (visibleNodeIds.has(selectedId) ? nodeMap.get(selectedId) : undefined) ??
    visibleNodes.find((n) => n.kind !== "hub") ??
    nodes[0];

  // Focus neighborhood (hovered takes preview precedence; otherwise selected)
  const focusId = hoveredId && visibleNodeIds.has(hoveredId) ? hoveredId : selectedNode.id;
  const neighborIds = useMemo(() => {
    const set = new Set<string>([focusId]);
    for (const edge of visibleEdges) {
      if (edge.from === focusId) set.add(edge.to);
      if (edge.to === focusId) set.add(edge.from);
    }
    return set;
  }, [visibleEdges, focusId]);

  const outgoingSteps = useMemo(() => {
    return visibleEdges
      .filter((edge) => edge.directed && edge.from === selectedNode.id)
      .map((edge) => nodeMap.get(edge.to))
      .filter((n): n is GuideNode => Boolean(n));
  }, [visibleEdges, nodeMap, selectedNode.id]);

  const incomingSteps = useMemo(() => {
    return visibleEdges
      .filter((edge) => edge.directed && edge.to === selectedNode.id)
      .map((edge) => nodeMap.get(edge.from))
      .filter((n): n is GuideNode => Boolean(n));
  }, [visibleEdges, nodeMap, selectedNode.id]);

  const clientToSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: clientX, y: clientY };
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: clientX, y: clientY };
    return {
      x: ((clientX - rect.left) / rect.width) * VIEW_W,
      y: ((clientY - rect.top) / rect.height) * VIEW_H,
    };
  };

  const handleNodePointerDown = (e: React.PointerEvent<SVGGElement>, id: string) => {
    e.stopPropagation();
    const p = posRef.current[id];
    if (!p) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const pt = clientToSvg(e.clientX, e.clientY);
    dragRef.current = {
      id,
      startClientX: pt.x,
      startClientY: pt.y,
      origX: p.ox,
      origY: p.oy,
      moved: false,
    };
    suppressClickRef.current = null;
  };

  const handleNodePointerMove = (e: React.PointerEvent<SVGGElement>, id: string) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== id) return;
    const pt = clientToSvg(e.clientX, e.clientY);
    const dx = pt.x - drag.startClientX;
    const dy = pt.y - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    const p = posRef.current[id];
    if (!p) return;
    p.ox = Math.max(40, Math.min(VIEW_W - 40, drag.origX + dx));
    p.oy = Math.max(36, Math.min(VIEW_H - 36, drag.origY + dy));
    p.x = p.ox;
    p.y = p.oy;
    paintGraphPositions();
  };

  const handleNodePointerUp = (e: React.PointerEvent<SVGGElement>, id: string) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== id) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (drag.moved) {
      suppressClickRef.current = id;
    }
    dragRef.current = null;
  };

  const handleNodeClick = (id: string) => {
    if (suppressClickRef.current === id) {
      suppressClickRef.current = null;
      return;
    }
    setSelectedId(id);
  };

  const handleResetLayout = () => {
    nodes.forEach((n, i) => {
      posRef.current[n.id] = { x: n.x, y: n.y, ox: n.x, oy: n.y, phase: i * 0.85 };
    });
    paintGraphPositions();
    setSelectedId("aegis");
    setFilter("all");
  };

  const isPromptCopied = copiedKey === `graph-prompt-${selectedNode.id}`;
  const isPromptFallback = fallbackKey === `graph-prompt-${selectedNode.id}`;

  return (
    <div ref={wrapperRef} className="w-full">
      {/* Minimal filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#3B4656]/70 bg-[#0D1017]/90 px-6 py-4 md:px-14">
        <div role="group" aria-label="Filter guide graph" className="flex flex-wrap items-center gap-2">
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(opt.id)}
                className={`hud-label inline-flex items-center gap-2 border px-3 py-1.5 text-[10px] transition-colors ${
                  active
                    ? "border-[#F2F1EE] bg-[#F2F1EE] font-bold text-[#0B0B0C]"
                    : "border-[#3B4656] bg-[#12161F] text-[#CBD5E1] hover:border-[#F2F1EE]"
                }`}
              >
                {opt.dot && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: active ? "#0B0B0C" : opt.dot }}
                  />
                )}
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-4">
          <span className="hud-label hidden text-[9px] text-[#94A3B8] sm:inline">
            Click node to read · Drag to rearrange
          </span>
          <button
            type="button"
            onClick={handleResetLayout}
            className="hud-label inline-flex items-center gap-1.5 border border-[#3B4656] bg-[#12161F] px-3 py-1.5 text-[10px] text-[#94A3B8] transition-colors hover:border-[#D4A037] hover:text-[#F2F1EE]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset Layout
          </button>
        </div>
      </div>

      {/* Main Obsidian-style graph canvas + single docked inspector */}
      <div className="px-6 py-8 md:px-14 md:py-10">
        <div className="grid w-full grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
          {/* Interactive SVG Graph Canvas */}
          <div className="relative min-h-[420px] overflow-hidden rounded-2xl border border-[#2E384A] bg-[#090B11]/92 sm:min-h-[540px]">
            <svg
              ref={svgRef}
              data-testid="obsidian-guide-graph"
              viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="Interactive AEGIS concept and workflow graph"
              className="h-full min-h-[420px] w-full select-none sm:min-h-[540px]"
            >
              <defs>
                <marker
                  id="graph-arrow"
                  viewBox="0 0 10 10"
                  refX="19"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#94A3B8" fillOpacity="0.65" />
                </marker>
                <marker
                  id="graph-arrow-active"
                  viewBox="0 0 10 10"
                  refX="19"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#F2F1EE" />
                </marker>
              </defs>

              {/* Show only matching background track labels */}
              <g className="pointer-events-none">
                {(filter === "all" || filter === "fast-lane") && (
                  <text x="455" y="64" fill="#1F9D8B" fontSize="10" fontFamily="IBM Plex Mono, monospace" letterSpacing="2" opacity="0.72">
                    FAST LANE · SMALL BUG
                  </text>
                )}
                {(filter === "all" || filter === "standard-lane") && (
                  <text x="430" y="210" fill="#D4A037" fontSize="10" fontFamily="IBM Plex Mono, monospace" letterSpacing="2" opacity="0.72">
                    STANDARD LANE · SCOPED FEATURE
                  </text>
                )}
                {(filter === "all" || filter === "full-aegis-lane") && (
                  <text x="430" y="505" fill="#60A5FA" fontSize="10" fontFamily="IBM Plex Mono, monospace" letterSpacing="2" opacity="0.72">
                    FULL AEGIS LANE · EPIC / HIGH RISK
                  </text>
                )}
              </g>

              {/* Visible Edges */}
              <g>
                {visibleEdges.map((edge) => {
                  const a = posRef.current[edge.from];
                  const b = posRef.current[edge.to];
                  const isFocused = edge.from === focusId || edge.to === focusId;
                  const opacity = isFocused ? 0.92 : hoveredId ? 0.16 : 0.42;

                  return (
                    <line
                      key={edge.id}
                      ref={(el) => {
                        edgeLineRefs.current[edge.id] = el;
                      }}
                      data-edge-id={edge.id}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={isFocused ? "#F2F1EE" : "#64748B"}
                      strokeWidth={isFocused ? 2 : 1.35}
                      strokeOpacity={opacity}
                      markerEnd={
                        edge.directed
                          ? isFocused
                            ? "url(#graph-arrow-active)"
                            : "url(#graph-arrow)"
                          : undefined
                      }
                      className="transition-opacity duration-200"
                    />
                  );
                })}
              </g>

              {/* Visible Nodes */}
              <g>
                {visibleNodes.map((node) => {
                  const p = posRef.current[node.id];
                  const isSelected = node.id === selectedNode.id;
                  const isHovered = node.id === hoveredId;
                  const isNeighbor = neighborIds.has(node.id);
                  const opacity =
                    isSelected || isHovered || isNeighbor ? 1 : hoveredId ? 0.28 : 0.92;

                  return (
                    <g
                      key={node.id}
                      ref={(el) => {
                        nodeGroupRefs.current[node.id] = el;
                      }}
                      transform={`translate(${p.x} ${p.y})`}
                      role="button"
                      tabIndex={0}
                      data-node-id={node.id}
                      aria-label={`${node.label}: ${node.title}`}
                      aria-pressed={isSelected}
                      opacity={opacity}
                      onPointerDown={(e) => handleNodePointerDown(e, node.id)}
                      onPointerMove={(e) => handleNodePointerMove(e, node.id)}
                      onPointerUp={(e) => handleNodePointerUp(e, node.id)}
                      onMouseEnter={() => setHoveredId(node.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onFocus={() => setHoveredId(node.id)}
                      onBlur={() => setHoveredId(null)}
                      onClick={() => handleNodeClick(node.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedId(node.id);
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      {(isSelected || isHovered) && (
                        <circle
                          r={node.radius + 9}
                          fill="none"
                          stroke={node.color}
                          strokeWidth="1.5"
                          strokeOpacity="0.65"
                        />
                      )}

                      <circle
                        r={node.radius}
                        fill={isSelected ? node.color : "#11151E"}
                        stroke={node.color}
                        strokeWidth={node.kind === "hub" ? 2.5 : isSelected ? 2 : 1.75}
                      />

                      {node.goldfishGate && !isSelected && (
                        <circle
                          r={node.radius - 5}
                          fill="none"
                          stroke="#D4A037"
                          strokeWidth="1"
                          strokeDasharray="2 2"
                        />
                      )}

                      {!isSelected && (
                        <circle
                          r={node.kind === "hub" ? 6 : 3.5}
                          fill={node.color}
                        />
                      )}

                      <text
                        y={node.radius + 16}
                        textAnchor="middle"
                        fill={isSelected || isHovered ? "#F2F1EE" : "#CBD5E1"}
                        fontSize={node.kind === "hub" ? 13 : 11}
                        fontWeight={node.kind === "hub" || isSelected ? 700 : 500}
                        fontFamily={
                          node.kind === "step"
                            ? "IBM Plex Mono, monospace"
                            : "Plus Jakarta Sans, Inter, sans-serif"
                        }
                      >
                        {node.label}
                      </text>

                      {node.shortTag && (
                        <text
                          y={-(node.radius + 8)}
                          textAnchor="middle"
                          fill="#94A3B8"
                          fontSize="9"
                          fontFamily="IBM Plex Mono, monospace"
                          letterSpacing="0.8"
                        >
                          {node.shortTag.toUpperCase()}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            </svg>
          </div>

          {/* Single clean docked Inspector Panel */}
          <aside
            data-testid="guide-node-inspector"
            aria-live="polite"
            className="flex flex-col gap-5 rounded-2xl border border-[#2E384A] bg-[#10141D]/95 p-7 md:p-8"
          >
          <div className="flex flex-col gap-2 border-b border-[#3B4656]/70 pb-5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="hud-label border px-2 py-0.5 text-[9px]"
                style={{
                  borderColor: selectedNode.color,
                  color: selectedNode.color,
                }}
              >
                {selectedNode.kind === "hub"
                  ? "Overview"
                  : selectedNode.kind === "concept"
                    ? "Core Concept"
                    : "Guided Step"}
              </span>
              {selectedNode.goldfishGate && (
                <span className="hud-label inline-flex items-center gap-1 border border-[#D4A037] bg-[#3B2E12] px-2 py-0.5 text-[9px] text-[#D4A037]">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Goldfish Gate
                </span>
              )}
            </div>

            <h3 className="font-display text-2xl font-bold text-[#F2F1EE]">
              {selectedNode.title}
            </h3>

            {selectedNode.subagentId && (
              <Link
                to={`/agents/${selectedNode.subagentId}`}
                className="font-mono-code w-fit text-xs text-[#94A3B8] hover:text-[#D4A037]"
              >
                Subagent: <span className="text-[#F2F1EE] underline decoration-[#3B4656]">{selectedNode.subagentLabel}</span>
              </Link>
            )}
          </div>

          <p className="text-sm leading-relaxed text-[#CBD5E1]">{selectedNode.summary}</p>

          {selectedNode.analogy && (
            <div className="border-l-2 border-[#D4A037] bg-[#161C27]/80 px-4 py-3">
              <p className="hud-label text-[9px] text-[#D4A037]">Everyday Analogy</p>
              <p className="mt-1 text-xs leading-relaxed text-[#CBD5E1]">
                {selectedNode.analogy}
              </p>
            </div>
          )}

          {selectedNode.commands && selectedNode.commands.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selectedNode.commands.map((cmd) => (
                <span
                  key={cmd}
                  className="font-mono-code border border-[#3B4656] bg-[#161C27] px-2.5 py-1 text-xs font-medium"
                  style={{ color: selectedNode.color }}
                >
                  {cmd}
                </span>
              ))}
            </div>
          )}

          {selectedNode.prompt && (
            <div className="border border-[#3B4656] bg-[#0B0D13]">
              <div className="flex items-center justify-between gap-2 border-b border-[#3B4656] px-3 py-2">
                <span className="hud-label text-[9px] text-[#94A3B8]">
                  Copyable Prompt
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copy(
                      selectedNode.prompt!,
                      `graph-prompt-${selectedNode.id}`,
                      promptRef.current
                    )
                  }
                  className="hud-label inline-flex items-center gap-1.5 border border-[#3B4656] bg-[#1A212B] px-2.5 py-1 text-[9px] text-[#F2F1EE] hover:border-[#D4A037]"
                >
                  {isPromptCopied ? (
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
                ref={promptRef}
                className="font-mono-code overflow-x-auto whitespace-pre-wrap px-3 py-3 text-xs leading-relaxed text-[#F2F1EE]"
              >
                {selectedNode.prompt}
              </pre>
              {isPromptFallback && (
                <p className="hud-label border-t border-[#3B4656] bg-[#1A212B] px-3 py-1.5 text-[9px] text-[#D4A037]">
                  Press Ctrl/Cmd+C to copy
                </p>
              )}
            </div>
          )}

          {selectedNode.outcome && (
            <div className="border-t border-[#3B4656]/70 pt-3">
              <p className="hud-label text-[9px] text-[#1F9D8B]">Expected outcome</p>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                {selectedNode.outcome}
              </p>
            </div>
          )}

          {/* Graph edge navigation */}
          {(outgoingSteps.length > 0 || incomingSteps.length > 0) && (
            <div className="mt-auto flex flex-col gap-2 border-t border-[#3B4656]/70 pt-4">
              {outgoingSteps.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="hud-label text-[9px] text-[#94A3B8]">Next Step</span>
                  {outgoingSteps.map((next) => (
                    <button
                      key={next.id}
                      type="button"
                      onClick={() => setSelectedId(next.id)}
                      className="flex items-center justify-between gap-2 border border-[#3B4656] bg-[#161C27] px-3 py-2 text-left transition-colors hover:border-[#F2F1EE] hover:bg-[#1E2634]"
                    >
                      <span className="font-mono-code text-xs font-medium text-[#F2F1EE]">
                        {next.label}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-[#D4A037]" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}

              {incomingSteps.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="hud-label text-[9px] text-[#94A3B8]">From:</span>
                  {incomingSteps.map((prev) => (
                    <button
                      key={prev.id}
                      type="button"
                      onClick={() => setSelectedId(prev.id)}
                      className="font-mono-code text-[11px] text-[#94A3B8] underline decoration-[#3B4656] hover:text-[#F2F1EE]"
                    >
                      {prev.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {selectedNode.linkTo && selectedNode.linkLabel && (
            <Link
              to={selectedNode.linkTo}
              className="hud-label inline-flex items-center justify-center gap-2 bg-[#F2F1EE] px-4 py-2.5 text-[10px] font-semibold text-[#0B0B0C] transition-opacity hover:opacity-85"
            >
              {selectedNode.linkLabel}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </aside>
        </div>
      </div>
    </div>
  );
}
