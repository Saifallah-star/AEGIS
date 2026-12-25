import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AGENT_METADATA, assetUrl, catalog, lanes } from "../lib/catalog";

interface OrbitBody {
  id: string;
  angle: number;
  baseSpeed: number; // rad/s (inner planets orbit faster than outer Pluto-like orbit)
  rx: number;
  ry: number;
  x: number;
  y: number;
  dragging: boolean;
}

interface DragState {
  id: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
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

// Inner (faster) to outer (majestic Pluto-like) planetary orbital speeds & starting angles
const ORBIT_SPECS: Array<{ angle: number; speed: number; label: string }> = [
  { angle: -2.4, speed: 0.34, label: "Orbit 1" },
  { angle: -0.7, speed: 0.28, label: "Orbit 2" },
  { angle: 0.45, speed: 0.23, label: "Orbit 3" },
  { angle: 2.15, speed: 0.19, label: "Orbit 4" },
  { angle: 3.05, speed: 0.16, label: "Orbit 5" },
  { angle: -1.55, speed: 0.13, label: "Orbit 6" },
];

const MASCOT_BOX = 120;
const MASCOT_HALF = MASCOT_BOX / 2;
const FALLBACK_WIDTH = 1200;
const FALLBACK_HEIGHT = 780;
const DRAG_THRESHOLD_PX = 6;
const MAX_SCROLL_BOOST = 6.5;
const SCROLL_DECAY_RATE = 3.6;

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

export function FloatingAgentsHero() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const arenaRef = useRef<HTMLDivElement | null>(null);
  const centerRef = useRef<HTMLDivElement | null>(null);
  const orbitSvgRef = useRef<SVGSVGElement | null>(null);
  const orbitEllipseRefs = useRef<(SVGEllipseElement | null)[]>([]);
  const elRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const bodiesRef = useRef<OrbitBody[]>([]);
  const hoveredIdRef = useRef<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickIdRef = useRef<string | null>(null);
  const scrollBoostRef = useRef<number>(0);
  const lastScrollYRef = useRef<number>(0);
  const arenaSizeRef = useRef<{ w: number; h: number }>({
    w: FALLBACK_WIDTH,
    h: FALLBACK_HEIGHT,
  });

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

  const applyTransform = (body: OrbitBody) => {
    const el = elRefs.current[body.id];
    if (!el) return;
    el.style.transform = `translate3d(${body.x.toFixed(1)}px, ${body.y.toFixed(1)}px, 0)`;
  };

  const placeOnOrbit = (body: OrbitBody, cx: number, cy: number) => {
    body.x = cx + Math.cos(body.angle) * body.rx - MASCOT_HALF;
    body.y = cy + Math.sin(body.angle) * body.ry - MASCOT_HALF;
  };

  useEffect(() => {
    hoveredIdRef.current = hoveredId;
  }, [hoveredId]);

  useEffect(() => {
    lastScrollYRef.current = typeof window !== "undefined" ? window.scrollY : 0;

    const computeOrbits = () => {
      const arenaRect = arenaRef.current?.getBoundingClientRect();
      const w = arenaRect && arenaRect.width > 120 ? arenaRect.width : FALLBACK_WIDTH;
      const h = arenaRect && arenaRect.height > 120 ? arenaRect.height : FALLBACK_HEIGHT;
      arenaSizeRef.current = { w, h };

      const cx = w / 2;
      const cy = h / 2;

      const centerRect = centerRef.current?.getBoundingClientRect();
      const coreHalfW =
        centerRect && centerRect.width > 60 ? centerRect.width / 2 : 240;
      const coreHalfH =
        centerRect && centerRect.height > 60 ? centerRect.height / 2 : 210;

      // Keep every orbit strictly outside the centered AEGIS sun block
      const minRx = Math.min(w * 0.44, coreHalfW + MASCOT_HALF + 16);
      const maxRx = Math.max(minRx + 40, w * 0.46 - MASCOT_HALF * 0.25);
      const minRy = Math.min(h * 0.40, coreHalfH + 18);
      const maxRy = Math.max(minRy + 28, h * 0.44);

      const count = Math.max(1, orderedAgents.length);
      const stepRx = count > 1 ? (maxRx - minRx) / (count - 1) : 0;
      const stepRy = count > 1 ? (maxRy - minRy) / (count - 1) : 0;

      if (orbitSvgRef.current) {
        orbitSvgRef.current.setAttribute("viewBox", `0 0 ${w} ${h}`);
      }

      const radii = orderedAgents.map((_, idx) => {
        const rx = minRx + stepRx * idx;
        const ry = minRy + stepRy * idx;
        const ellipse = orbitEllipseRefs.current[idx];
        if (ellipse) {
          ellipse.setAttribute("cx", cx.toFixed(1));
          ellipse.setAttribute("cy", cy.toFixed(1));
          ellipse.setAttribute("rx", rx.toFixed(1));
          ellipse.setAttribute("ry", ry.toFixed(1));
        }
        return { rx, ry };
      });

      return { w, h, cx, cy, radii };
    };

    const initial = computeOrbits();
    bodiesRef.current = orderedAgents.map((agent, idx) => {
      const spec = ORBIT_SPECS[idx % ORBIT_SPECS.length];
      const { rx, ry } = initial.radii[idx];
      const body: OrbitBody = {
        id: agent.id,
        angle: spec.angle,
        baseSpeed: spec.speed,
        rx,
        ry,
        x: 0,
        y: 0,
        dragging: false,
      };
      placeOnOrbit(body, initial.cx, initial.cy);
      return body;
    });

    for (const body of bodiesRef.current) {
      applyTransform(body);
    }

    const handleResize = () => {
      const next = computeOrbits();
      bodiesRef.current.forEach((body, idx) => {
        body.rx = next.radii[idx].rx;
        body.ry = next.radii[idx].ry;
        if (!body.dragging) {
          placeOnOrbit(body, next.cx, next.cy);
          applyTransform(body);
        }
      });
    };

    const handleScroll = () => {
      const currentY = window.scrollY;
      const delta = Math.abs(currentY - lastScrollYRef.current);
      lastScrollYRef.current = currentY;
      if (delta > 0) {
        // Accelerate planetary orbits smoothly while scrolling
        scrollBoostRef.current = Math.min(
          MAX_SCROLL_BOOST,
          scrollBoostRef.current + delta * 0.045
        );
      }
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleScroll, { passive: true });

    if (prefersReducedMotion()) {
      return () => {
        window.removeEventListener("resize", handleResize);
        window.removeEventListener("scroll", handleScroll);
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

      // Decay scroll acceleration back to normal planetary cruise (1×)
      scrollBoostRef.current *= Math.exp(-SCROLL_DECAY_RATE * dt);
      if (scrollBoostRef.current < 0.01) scrollBoostRef.current = 0;
      const speedMultiplier = 1 + scrollBoostRef.current;

      const { w, h } = arenaSizeRef.current;
      const cx = w / 2;
      const cy = h / 2;

      for (const body of bodiesRef.current) {
        if (body.dragging || hoveredIdRef.current === body.id) continue;
        body.angle += body.baseSpeed * speedMultiplier * dt;
        placeOnOrbit(body, cx, cy);
        applyTransform(body);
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
      window.removeEventListener("scroll", handleScroll);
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
    body.x = clamp(drag.originX + dx, 8, Math.max(8, w - MASCOT_BOX - 8));
    body.y = clamp(drag.originY + dy, 8, Math.max(8, h - MASCOT_BOX - 8));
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
      if (drag.moved) {
        // Snap orbital angle to the closest point on its planetary track
        const { w, h } = arenaSizeRef.current;
        const cx = w / 2;
        const cy = h / 2;
        body.angle = Math.atan2(
          (body.y + MASCOT_HALF - cy) / Math.max(1, body.ry),
          (body.x + MASCOT_HALF - cx) / Math.max(1, body.rx)
        );
      }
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
      className="relative flex min-h-[calc(100svh-3rem)] w-full flex-col items-center justify-center overflow-hidden bg-transparent px-6 py-16 md:min-h-[820px] md:px-14"
    >
      {/* Desktop solar-system orbit arena */}
      <div
        ref={arenaRef}
        data-testid="roaming-mascot-arena"
        className="pointer-events-none absolute inset-0 z-10 hidden md:block"
      >
        {/* Concentric planetary orbit tracks around the centered AEGIS sun */}
        <svg
          ref={orbitSvgRef}
          data-testid="solar-orbit-tracks"
          aria-hidden="true"
          viewBox={`0 0 ${FALLBACK_WIDTH} ${FALLBACK_HEIGHT}`}
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          {orderedAgents.map((agent, idx) => (
            <ellipse
              key={agent.id}
              ref={(el) => {
                orbitEllipseRefs.current[idx] = el;
              }}
              data-orbit-ring={agent.id}
              cx={FALLBACK_WIDTH / 2}
              cy={FALLBACK_HEIGHT / 2}
              rx={340 + idx * 36}
              ry={240 + idx * 24}
              fill="none"
              stroke="#CBD5E1"
              strokeWidth="1"
              strokeOpacity={hoveredId === agent.id ? 0.34 : 0.11}
              strokeDasharray={idx % 2 === 0 ? "3 7" : "none"}
              className="transition-[stroke-opacity] duration-200"
            />
          ))}
        </svg>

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
          const spec = ORBIT_SPECS[idx % ORBIT_SPECS.length];
          const initRx = 340 + idx * 36;
          const initRy = 240 + idx * 24;
          const initX = Math.round(FALLBACK_WIDTH / 2 + Math.cos(spec.angle) * initRx - MASCOT_HALF);
          const initY = Math.round(FALLBACK_HEIGHT / 2 + Math.sin(spec.angle) * initRy - MASCOT_HALF);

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
                className={`mascot-roam-img pointer-events-none h-24 w-24 object-contain xl:h-28 xl:w-28 ${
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

      {/* Centered "Sun": AEGIS logo + wordmark + CTAs + metrics */}
      <div
        ref={centerRef}
        className="pointer-events-none relative z-20 flex max-w-[460px] flex-col items-center text-center"
      >
        <img
          src={assetUrl("AEGIS.png")}
          alt="AEGIS main emblem"
          fetchPriority="high"
          decoding="async"
          className="mb-4 h-28 w-28 object-contain drop-shadow-[0_12px_36px_rgba(242,241,238,0.16)] md:h-32 md:w-32"
        />
        <p className="hud-label mb-3 rounded-full bg-[#14171F] px-3.5 py-1.5 text-[#2DD4BF] shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
          {catalog.totals.skillCount} Skills · {catalog.totals.subagentCount} Subagents ·{" "}
          {lanes.length} Lanes
        </p>
        <h1 className="font-display text-6xl font-bold tracking-[0.06em] text-[#F2F1EE] md:text-7xl">
          AEGIS
        </h1>
        <p className="mt-4 max-w-[400px] text-sm leading-relaxed text-[#CBD5E1]/90 md:text-base">
          Agents orbit the AEGIS core like planets — scroll to accelerate their orbits,
          hover to magnify, drag to reposition, or click to inspect.
        </p>

        <div className="pointer-events-auto mt-6 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
          <Link
            to="/guide"
            className="hud-label w-full rounded-lg bg-[#F2F1EE] px-5 py-3 text-center font-semibold text-[#0B0B0C] transition-all hover:-translate-y-0.5 hover:opacity-90 sm:w-auto"
          >
            Start Beginner Guide
          </Link>
          <Link
            to="/install"
            className="hud-label w-full rounded-lg bg-[#14171F] px-5 py-3 text-center text-[#F2F1EE] shadow-[0_4px_16px_rgba(0,0,0,0.35)] transition-all hover:-translate-y-0.5 hover:bg-[#1E2330] sm:w-auto"
          >
            Install AEGIS
          </Link>
        </div>

        <div
          aria-label="Repository summary metrics"
          className="pointer-events-auto mt-7 grid w-full grid-cols-2 gap-2 sm:grid-cols-4"
        >
          <div className="rounded-xl bg-[#14171F] px-3 py-3 shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
            <p className="font-display text-lg font-bold text-[#F2F1EE]">
              {catalog.totals.skillCount}
            </p>
            <p className="hud-label text-[9px] text-[#94A3B8]">Skills</p>
          </div>
          <div className="rounded-xl bg-[#14171F] px-3 py-3 shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
            <p className="font-display text-lg font-bold text-[#F2F1EE]">
              {catalog.totals.subagentCount}
            </p>
            <p className="hud-label text-[9px] text-[#94A3B8]">Subagents</p>
          </div>
          <div className="rounded-xl bg-[#14171F] px-3 py-3 shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
            <p className="font-display text-lg font-bold text-[#F2F1EE]">
              {lanes.length}
            </p>
            <p className="hud-label text-[9px] text-[#94A3B8]">Lanes</p>
          </div>
          <div className="rounded-xl bg-[#14171F] px-3 py-3 shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
            <p className="font-mono-code text-lg font-bold text-[#2DD4BF]">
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
