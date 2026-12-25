import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AGENT_METADATA, assetUrl, catalog, lanes } from "../lib/catalog";

interface RoamBody {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dragging: boolean;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface DragState {
  id: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  lastClientX: number;
  lastClientY: number;
  lastTime: number;
  moved: boolean;
}

const ORDERED_IDS = [
  "triage-agent",
  "researcher",
  "debugger",
  "architect",
  "implementer",
  "reviewer",
];

// Normalized initial anchors strictly along left/right outer edges
const INITIAL_ANCHORS: Array<{ fx: number; fy: number; vx: number; vy: number }> = [
  { fx: 0.04, fy: 0.14, vx: 24, vy: 18 },
  { fx: 0.06, fy: 0.44, vx: -20, vy: 22 },
  { fx: 0.04, fy: 0.74, vx: 26, vy: -18 },
  { fx: 0.85, fy: 0.14, vx: -24, vy: 18 },
  { fx: 0.83, fy: 0.44, vx: 20, vy: -24 },
  { fx: 0.85, fy: 0.74, vx: -26, vy: -18 },
];

const MASCOT_BOX = 132;
const MASCOT_HALF = MASCOT_BOX / 2;
const FALLBACK_WIDTH = 1120;
const FALLBACK_HEIGHT = 720;
const CENTER_PAD = 32;
const PRE_REPEL_BAND = 26;
const DRAG_THRESHOLD_PX = 6;
const MIN_CRUISE_SPEED = 20;
const MAX_CRUISE_SPEED = 42;
const MAX_TOSS_SPEED = 260;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function fallbackCenterBox(w: number, h: number): Box {
  return {
    left: w * 0.26,
    right: w * 0.74,
    top: h * 0.14,
    bottom: h * 0.86,
  };
}

/**
 * Push a mascot AABB strictly outside the padded center exclusion box and
 * reflect velocity along the shallowest penetration axis.
 */
function resolveCenterExclusion(
  body: RoamBody,
  zone: Box,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  reflectVelocity: boolean
) {
  const exLeft = zone.left - CENTER_PAD;
  const exRight = zone.right + CENTER_PAD;
  const exTop = zone.top - CENTER_PAD;
  const exBottom = zone.bottom + CENTER_PAD;

  const bLeft = body.x;
  const bRight = body.x + MASCOT_BOX;
  const bTop = body.y;
  const bBottom = body.y + MASCOT_BOX;

  const overlapX = Math.min(bRight, exRight) - Math.max(bLeft, exLeft);
  const overlapY = Math.min(bBottom, exBottom) - Math.max(bTop, exTop);

  if (overlapX > 0 && overlapY > 0) {
    const pushLeftDist = bRight - exLeft;
    const pushRightDist = exRight - bLeft;
    const pushUpDist = bBottom - exTop;
    const pushDownDist = exBottom - bTop;

    // Pick only push directions that fit inside the arena bounds when possible
    const candidates: Array<{ axis: "x" | "y"; dir: number; dist: number; nextX: number; nextY: number }> = [
      { axis: "x", dir: -1, dist: pushLeftDist, nextX: exLeft - MASCOT_BOX, nextY: body.y },
      { axis: "x", dir: 1, dist: pushRightDist, nextX: exRight, nextY: body.y },
      { axis: "y", dir: -1, dist: pushUpDist, nextX: body.x, nextY: exTop - MASCOT_BOX },
      { axis: "y", dir: 1, dist: pushDownDist, nextX: body.x, nextY: exBottom },
    ];

    const valid = candidates.filter(
      (c) =>
        c.nextX >= bounds.minX - 4 &&
        c.nextX <= bounds.maxX + 4 &&
        c.nextY >= bounds.minY - 4 &&
        c.nextY <= bounds.maxY + 4
    );

    const pool = valid.length > 0 ? valid : candidates;
    pool.sort((a, b) => a.dist - b.dist);
    const best = pool[0];

    body.x = clamp(best.nextX, bounds.minX, bounds.maxX);
    body.y = clamp(best.nextY, bounds.minY, bounds.maxY);

    if (reflectVelocity) {
      if (best.axis === "x") {
        body.vx = best.dir < 0 ? -Math.abs(body.vx || 24) : Math.abs(body.vx || 24);
      } else {
        body.vy = best.dir < 0 ? -Math.abs(body.vy || 24) : Math.abs(body.vy || 24);
      }
    }
    return;
  }

  if (!reflectVelocity) return;

  // Soft pre-repulsion band just outside the padded center zone so motion feels smooth
  const nearX = bRight > exLeft - PRE_REPEL_BAND && bLeft < exRight + PRE_REPEL_BAND;
  const nearY = bBottom > exTop - PRE_REPEL_BAND && bTop < exBottom + PRE_REPEL_BAND;
  if (nearX && nearY) {
    const cx = (exLeft + exRight) / 2;
    const cy = (exTop + exBottom) / 2;
    const dx = body.x + MASCOT_HALF - cx;
    const dy = body.y + MASCOT_HALF - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > 0) {
      if (Math.abs(dx) / Math.max(1, exRight - exLeft) >= Math.abs(dy) / Math.max(1, exBottom - exTop)) {
        body.vx += Math.sign(dx) * 4.5;
      } else {
        body.vy += Math.sign(dy) * 4.5;
      }
    }
  }
}

export function FloatingAgentsHero() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const arenaRef = useRef<HTMLDivElement | null>(null);
  const centerRef = useRef<HTMLDivElement | null>(null);
  const elRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const bodiesRef = useRef<RoamBody[]>([]);
  const hoveredIdRef = useRef<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickIdRef = useRef<string | null>(null);
  const arenaSizeRef = useRef<{ w: number; h: number }>({
    w: FALLBACK_WIDTH,
    h: FALLBACK_HEIGHT,
  });
  const centerZoneRef = useRef<Box>(fallbackCenterBox(FALLBACK_WIDTH, FALLBACK_HEIGHT));

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const byId = new Map(catalog.subagents.map((a) => [a.id, a]));
  const orderedAgents = ORDERED_IDS.map((id) => byId.get(id)).filter(
    (a): a is NonNullable<typeof a> => Boolean(a)
  );
  for (const agent of catalog.subagents) {
    if (!orderedAgents.some((a) => a.id === agent.id)) {
      orderedAgents.push(agent);
    }
  }

  const indexPct = (
    (catalog.totals.indexTokenTotal / catalog.totals.referenceContextWindow) *
    100
  ).toFixed(2);

  const applyTransform = (body: RoamBody) => {
    const el = elRefs.current[body.id];
    if (!el) return;
    el.style.transform = `translate3d(${body.x.toFixed(1)}px, ${body.y.toFixed(1)}px, 0)`;
  };

  useEffect(() => {
    hoveredIdRef.current = hoveredId;
  }, [hoveredId]);

  useEffect(() => {
    const measure = () => {
      const arena = arenaRef.current;
      const arenaRect = arena?.getBoundingClientRect();
      const w = arenaRect && arenaRect.width > 120 ? arenaRect.width : FALLBACK_WIDTH;
      const h = arenaRect && arenaRect.height > 120 ? arenaRect.height : FALLBACK_HEIGHT;
      arenaSizeRef.current = { w, h };

      const center = centerRef.current;
      const centerRect = center?.getBoundingClientRect();
      if (arenaRect && centerRect && centerRect.width > 40 && centerRect.height > 40 && arenaRect.width > 120) {
        centerZoneRef.current = {
          left: centerRect.left - arenaRect.left,
          right: centerRect.right - arenaRect.left,
          top: centerRect.top - arenaRect.top,
          bottom: centerRect.bottom - arenaRect.top,
        };
      } else {
        centerZoneRef.current = fallbackCenterBox(w, h);
      }
      return { w, h };
    };

    const initialSize = measure();
    const initBounds = {
      minX: 12,
      maxX: Math.max(12, initialSize.w - MASCOT_BOX - 12),
      minY: 20,
      maxY: Math.max(20, initialSize.h - MASCOT_BOX - 20),
    };

    bodiesRef.current = orderedAgents.map((agent, idx) => {
      const anchor = INITIAL_ANCHORS[idx % INITIAL_ANCHORS.length];
      const body: RoamBody = {
        id: agent.id,
        x: clamp(anchor.fx * initialSize.w, initBounds.minX, initBounds.maxX),
        y: clamp(anchor.fy * initialSize.h, initBounds.minY, initBounds.maxY),
        vx: anchor.vx,
        vy: anchor.vy,
        dragging: false,
      };
      resolveCenterExclusion(body, centerZoneRef.current, initBounds, false);
      return body;
    });

    for (const body of bodiesRef.current) {
      applyTransform(body);
    }

    const handleResize = () => {
      const next = measure();
      const bounds = {
        minX: 12,
        maxX: Math.max(12, next.w - MASCOT_BOX - 12),
        minY: 20,
        maxY: Math.max(20, next.h - MASCOT_BOX - 20),
      };
      for (const body of bodiesRef.current) {
        body.x = clamp(body.x, bounds.minX, bounds.maxX);
        body.y = clamp(body.y, bounds.minY, bounds.maxY);
        resolveCenterExclusion(body, centerZoneRef.current, bounds, false);
        applyTransform(body);
      }
    };

    window.addEventListener("resize", handleResize);

    if (prefersReducedMotion()) {
      return () => {
        window.removeEventListener("resize", handleResize);
      };
    }

    let rafId: number | null = null;
    let lastTs = performance.now();
    let isInView = true;

    const step = (ts: number) => {
      rafId = null;
      if (!isInView || document.hidden) return;
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const { w, h } = arenaSizeRef.current;
      const bounds = {
        minX: 12,
        minY: 20,
        maxX: Math.max(12, w - MASCOT_BOX - 12),
        maxY: Math.max(20, h - MASCOT_BOX - 20),
      };

      const bodies = bodiesRef.current;

      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.dragging || hoveredIdRef.current === b.id) {
          continue;
        }

        b.x += b.vx * dt;
        b.y += b.vy * dt;

        // Hard wall bounces
        if (b.x <= bounds.minX) {
          b.x = bounds.minX;
          b.vx = Math.abs(b.vx);
        } else if (b.x >= bounds.maxX) {
          b.x = bounds.maxX;
          b.vx = -Math.abs(b.vx);
        }
        if (b.y <= bounds.minY) {
          b.y = bounds.minY;
          b.vy = Math.abs(b.vy);
        } else if (b.y >= bounds.maxY) {
          b.y = bounds.maxY;
          b.vy = -Math.abs(b.vy);
        }

        // Strict exclusion around centered AEGIS logo, title, CTAs & metrics
        resolveCenterExclusion(b, centerZoneRef.current, bounds, true);

        // Soft mascot-to-mascot separation so they don't overlap
        const bcx = b.x + MASCOT_HALF;
        const bcy = b.y + MASCOT_HALF;
        for (let j = i + 1; j < bodies.length; j++) {
          const other = bodies[j];
          const dx = bcx - (other.x + MASCOT_HALF);
          const dy = bcy - (other.y + MASCOT_HALF);
          const dist = Math.hypot(dx, dy);
          if (dist > 0 && dist < 156) {
            const force = ((156 - dist) / 156) * 85 * dt;
            const ux = dx / dist;
            const uy = dy / dist;
            if (!b.dragging && hoveredIdRef.current !== b.id) {
              b.vx += ux * force;
              b.vy += uy * force;
            }
            if (!other.dragging && hoveredIdRef.current !== other.id) {
              other.vx -= ux * force;
              other.vy -= uy * force;
            }
          }
        }

        // Ease toss speed back down to gentle cruising speed
        const speed = Math.hypot(b.vx, b.vy);
        if (speed > MAX_CRUISE_SPEED) {
          const damp = 1 - Math.min(0.9, 1.4 * dt);
          b.vx *= damp;
          b.vy *= damp;
        } else if (speed > 0 && speed < MIN_CRUISE_SPEED) {
          const boost = MIN_CRUISE_SPEED / speed;
          b.vx *= boost;
          b.vy *= boost;
        }

        applyTransform(b);
      }

      rafId = window.requestAnimationFrame(step);
    };

    const startLoop = () => {
      if (rafId === null && isInView && !document.hidden) {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(step);
      }
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === "function" && sectionRef.current) {
      io = new IntersectionObserver(
        (entries) => {
          isInView = entries.some((entry) => entry.isIntersecting);
          if (isInView) startLoop();
          else stopLoop();
        },
        { threshold: 0.01 }
      );
      io.observe(sectionRef.current);
    }

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };
    document.addEventListener("visibilitychange", onVisibility);

    startLoop();

    return () => {
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", onVisibility);
      io?.disconnect();
      stopLoop();
    };
    // orderedAgents derived from static catalog
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePointerDown = (
    e: React.PointerEvent<HTMLAnchorElement>,
    agentId: string
  ) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const body = bodiesRef.current.find((b) => b.id === agentId);
    if (!body) return;

    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      id: agentId,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: body.x,
      originY: body.y,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      lastTime: performance.now(),
      moved: false,
    };
    suppressClickIdRef.current = null;
  };

  const handlePointerMove = (
    e: React.PointerEvent<HTMLAnchorElement>,
    agentId: string
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== agentId || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      drag.moved = true;
      setDraggingId(agentId);
      const body = bodiesRef.current.find((b) => b.id === agentId);
      if (body) body.dragging = true;
    }

    if (!drag.moved) return;

    const body = bodiesRef.current.find((b) => b.id === agentId);
    if (!body) return;

    const { w, h } = arenaSizeRef.current;
    const bounds = {
      minX: 12,
      minY: 20,
      maxX: Math.max(12, w - MASCOT_BOX - 12),
      maxY: Math.max(20, h - MASCOT_BOX - 20),
    };
    body.x = clamp(drag.originX + dx, bounds.minX, bounds.maxX);
    body.y = clamp(drag.originY + dy, bounds.minY, bounds.maxY);

    const now = performance.now();
    const dt = Math.max(0.008, (now - drag.lastTime) / 1000);
    body.vx = clamp((e.clientX - drag.lastClientX) / dt, -MAX_TOSS_SPEED, MAX_TOSS_SPEED);
    body.vy = clamp((e.clientY - drag.lastClientY) / dt, -MAX_TOSS_SPEED, MAX_TOSS_SPEED);
    drag.lastClientX = e.clientX;
    drag.lastClientY = e.clientY;
    drag.lastTime = now;

    applyTransform(body);
  };

  const finishDrag = (
    e: React.PointerEvent<HTMLAnchorElement>,
    agentId: string
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== agentId || drag.pointerId !== e.pointerId) return;

    e.currentTarget.releasePointerCapture?.(e.pointerId);
    const body = bodiesRef.current.find((b) => b.id === agentId);
    if (body) {
      body.dragging = false;
      const { w, h } = arenaSizeRef.current;
      const bounds = {
        minX: 12,
        minY: 20,
        maxX: Math.max(12, w - MASCOT_BOX - 12),
        maxY: Math.max(20, h - MASCOT_BOX - 20),
      };
      resolveCenterExclusion(body, centerZoneRef.current, bounds, true);
      applyTransform(body);
    }
    if (drag.moved) {
      suppressClickIdRef.current = agentId;
      setDraggingId(null);
    }
    dragRef.current = null;
  };

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    agentId: string
  ) => {
    if (suppressClickIdRef.current === agentId) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickIdRef.current = null;
    }
  };

  return (
    <section
      ref={sectionRef}
      id="agents"
      className="relative flex min-h-[calc(100svh-3rem)] w-full flex-col items-center justify-center overflow-hidden bg-transparent px-6 py-16 md:px-14"
    >
      {/* Desktop roaming & draggable mascot arena */}
      <div
        ref={arenaRef}
        data-testid="roaming-mascot-arena"
        className="pointer-events-none absolute inset-0 z-10 hidden md:block"
      >
        {orderedAgents.map((agent, idx) => {
          const meta = AGENT_METADATA[agent.id] || {
            accent: "#D4A037",
            useFor: agent.roleSummary,
            avoid: "",
            floatClass: "agent-float-a",
            delay: "0s",
          };
          const isHovered = hoveredId === agent.id;
          const isDragging = draggingId === agent.id;
          const anchor = INITIAL_ANCHORS[idx % INITIAL_ANCHORS.length];
          const initX = Math.round(anchor.fx * FALLBACK_WIDTH);
          const initY = Math.round(anchor.fy * FALLBACK_HEIGHT);

          return (
            <Link
              key={agent.id}
              ref={(el) => {
                elRefs.current[agent.id] = el;
              }}
              to={`/agents/${agent.id}`}
              draggable={false}
              data-roam-id={agent.id}
              data-dragging={isDragging ? "true" : "false"}
              aria-label={`Inspect ${agent.name} subagent`}
              onPointerDown={(e) => handlePointerDown(e, agent.id)}
              onPointerMove={(e) => handlePointerMove(e, agent.id)}
              onPointerUp={(e) => finishDrag(e, agent.id)}
              onPointerCancel={(e) => finishDrag(e, agent.id)}
              onClick={(e) => handleLinkClick(e, agent.id)}
              onMouseEnter={() => setHoveredId(agent.id)}
              onMouseLeave={() => setHoveredId(null)}
              onFocus={() => setHoveredId(agent.id)}
              onBlur={() => setHoveredId(null)}
              style={{
                transform: `translate3d(${initX}px, ${initY}px, 0)`,
                zIndex: isDragging ? 40 : isHovered ? 30 : 20,
                width: MASCOT_BOX,
                height: MASCOT_BOX,
              }}
              className="mascot-roam-item group pointer-events-auto absolute left-0 top-0 flex cursor-grab flex-col items-center justify-center select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D4A037] active:cursor-grabbing"
            >
              <span
                className={`hud-label pointer-events-none absolute -top-7 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap bg-[#F2F1EE] px-2.5 py-1 font-bold text-[#0B0B0C] transition-all duration-150 ${
                  isHovered || isDragging
                    ? "translate-y-0 opacity-100"
                    : "translate-y-1 opacity-0 group-hover:translate-y-0 group-hover:opacity-100"
                }`}
              >
                {agent.name}
              </span>
              <img
                src={assetUrl(agent.mascotAsset)}
                alt={`${agent.name} mascot`}
                draggable={false}
                decoding="async"
                style={{
                  filter:
                    isHovered || isDragging
                      ? `drop-shadow(0 18px 28px rgba(0, 0, 0, 0.65)) drop-shadow(0 0 22px ${meta.accent}44)`
                      : "drop-shadow(0 10px 20px rgba(0, 0, 0, 0.45))",
                }}
                className={`mascot-roam-img pointer-events-none h-28 w-28 object-contain xl:h-32 xl:w-32 ${
                  isDragging
                    ? "scale-130"
                    : isHovered
                      ? "scale-125"
                      : "group-hover:scale-125"
                }`}
              />
            </Link>
          );
        })}
      </div>

      {/* Center main AEGIS logo + wordmark + CTAs + stats */}
      <div
        ref={centerRef}
        className="pointer-events-none relative z-20 flex max-w-[520px] flex-col items-center text-center"
      >
        <img
          src={assetUrl("AEGIS.png")}
          alt="AEGIS main emblem"
          fetchPriority="high"
          decoding="async"
          className="mb-5 h-32 w-32 object-contain drop-shadow-[0_12px_32px_rgba(0,0,0,0.55)] md:h-36 md:w-36"
        />
        <p className="hud-label mb-4 border border-[#3B4656]/80 bg-[#12161F]/92 px-3.5 py-1.5 text-[#1F9D8B]">
          {catalog.totals.skillCount} Skills · {catalog.totals.subagentCount} Subagents ·{" "}
          {lanes.length} Lanes
        </p>
        <h1 className="font-display text-6xl font-bold tracking-[0.06em] text-[#F2F1EE] md:text-8xl">
          AEGIS
        </h1>
        <p className="mt-5 max-w-[440px] text-base leading-relaxed text-[#CBD5E1]/90 md:text-lg">
          Drag or toss any roaming agent mascot. Hover to magnify and reveal its name.
          Click to inspect its role, permissions, and bound skills.
        </p>

        <div className="pointer-events-auto mt-8 flex w-full flex-col items-center justify-center gap-3.5 sm:w-auto sm:flex-row">
          <Link
            to="/guide"
            className="hud-label w-full bg-[#F2F1EE] px-6 py-3.5 text-center font-semibold text-[#0B0B0C] transition-all hover:-translate-y-0.5 hover:opacity-90 sm:w-auto"
          >
            Start Beginner Guide
          </Link>
          <Link
            to="/install"
            className="hud-label w-full border border-[#3B4656]/90 bg-[#12161F]/92 px-6 py-3.5 text-center text-[#F2F1EE] transition-all hover:-translate-y-0.5 hover:border-[#D4A037] sm:w-auto"
          >
            Install AEGIS
          </Link>
        </div>

        <div
          aria-label="Repository summary metrics"
          className="pointer-events-auto mt-10 grid w-full grid-cols-2 gap-px border border-[#3B4656]/80 bg-[#3B4656]/70 sm:grid-cols-4"
        >
          <div className="bg-[#12161F]/80 px-4 py-3.5">
            <p className="font-display text-xl font-bold text-[#F2F1EE]">
              {catalog.totals.skillCount}
            </p>
            <p className="hud-label text-[9px] text-[#94A3B8]">Skills</p>
          </div>
          <div className="bg-[#12161F]/80 px-4 py-3.5">
            <p className="font-display text-xl font-bold text-[#F2F1EE]">
              {catalog.totals.subagentCount}
            </p>
            <p className="hud-label text-[9px] text-[#94A3B8]">Subagents</p>
          </div>
          <div className="bg-[#12161F]/80 px-4 py-3.5">
            <p className="font-display text-xl font-bold text-[#F2F1EE]">
              {lanes.length}
            </p>
            <p className="hud-label text-[9px] text-[#94A3B8]">Lanes</p>
          </div>
          <div className="bg-[#12161F]/80 px-4 py-3.5">
            <p className="font-mono-code text-xl font-bold text-[#1F9D8B]">
              ~{catalog.totals.indexTokenTotal.toLocaleString()}
            </p>
            <p className="hud-label text-[9px] text-[#94A3B8]">{indexPct}% of 128k</p>
          </div>
        </div>
      </div>

      {/* Mobile frameless floating mascot grid */}
      <div className="relative z-10 mt-12 grid w-full max-w-sm grid-cols-3 gap-6 md:hidden">
        {orderedAgents.map((agent, idx) => {
          const floatClass =
            idx % 3 === 0 ? "agent-float-a" : idx % 3 === 1 ? "agent-float-b" : "agent-float-c";
          return (
            <Link
              key={agent.id}
              to={`/agents/${agent.id}`}
              aria-label={`Inspect ${agent.name} subagent`}
              className={`agent-float-wrap flex flex-col items-center gap-1.5 ${floatClass}`}
            >
              <img
                src={assetUrl(agent.mascotAsset)}
                alt={`${agent.name} mascot`}
                decoding="async"
                className="h-20 w-20 object-contain transition-transform duration-200 hover:scale-115"
              />
              <span className="hud-label text-[9px] text-[#F2F1EE]">{agent.name}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
