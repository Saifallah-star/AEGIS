import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AGENT_METADATA, assetUrl, catalog, lanes } from "../lib/catalog";

interface OrbitBody {
  id: string;
  angle: number;
  depth: number; // 0 = deep far center, 1 = exits past viewport edge
  angularSpeed: number; // rad/s
  radialSpeed: number; // depth units / s
  x: number;
  y: number;
  scale: number;
  opacity: number;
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

// Evenly staggered angles and visible depths so all 6 subagents stay on screen for multiple full orbits
const ORBIT_SPECS: Array<{ angle: number; depth: number; angularSpeed: number; radialSpeed: number }> = [
  { angle: -2.6, depth: 0.24, angularSpeed: 0.38, radialSpeed: 0.015 },
  { angle: -1.55, depth: 0.35, angularSpeed: 0.36, radialSpeed: 0.016 },
  { angle: -0.5, depth: 0.46, angularSpeed: 0.34, radialSpeed: 0.015 },
  { angle: 0.55, depth: 0.57, angularSpeed: 0.33, radialSpeed: 0.017 },
  { angle: 1.6, depth: 0.68, angularSpeed: 0.31, radialSpeed: 0.016 },
  { angle: 2.65, depth: 0.78, angularSpeed: 0.30, radialSpeed: 0.015 },
];

const MASCOT_BOX = 120;
const MASCOT_HALF = MASCOT_BOX / 2;
const FALLBACK_WIDTH = 1200;
const FALLBACK_HEIGHT = 780;
const DRAG_THRESHOLD_PX = 6;
const MAX_SCROLL_BOOST = 6.5;
const SCROLL_DECAY_RATE = 3.6;
const RESPAWN_START = 0.86;
const RESPAWN_DEPTH = 0.14;
const TRAIL_SAMPLES = 10;
const TRAIL_ANGLE_SPAN = 0.48;
const TRAIL_DEPTH_SPAN = 0.025;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function projectDepth(depth: number, w: number, h: number) {
  const d = clamp(depth, 0, 1);
  const p = Math.pow(d, 1.35);
  const rx = lerp(w * 0.15, w * 0.55, p);
  const ry = lerp(h * 0.15, h * 0.55, p);
  const scale = lerp(0.42, 1.22, Math.pow(d, 1.15));

  let opacity = 1;
  if (d < RESPAWN_DEPTH) {
    const t = d / RESPAWN_DEPTH;
    opacity = 1 - Math.pow(1 - t, 2);
  } else if (d > 0.88) {
    opacity = Math.max(0, 1 - (d - 0.88) / 0.12);
  }

  return { rx, ry, scale, opacity };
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
  const orbitSvgRef = useRef<SVGSVGElement | null>(null);
  const orbitEllipseRefs = useRef<(SVGEllipseElement | null)[]>([]);
  const trailPathRefs = useRef<(SVGPathElement | null)[]>([]);
  const trailGradRefs = useRef<(SVGLinearGradientElement | null)[]>([]);
  const elRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const echoRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const bodiesRef = useRef<OrbitBody[]>([]);
  const hoveredIdRef = useRef<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickIdRef = useRef<string | null>(null);
  const scrollVelocityRef = useRef<number>(0);
  const orbitDirRef = useRef<1 | -1>(1);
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
    const isHovered = hoveredIdRef.current === body.id;
    const finalScale = body.dragging ? 1 : isHovered ? Math.max(1.05, body.scale * 1.12) : body.scale;
    const finalOpacity = body.dragging || isHovered ? 1 : body.opacity;
    el.style.transform = `translate3d(${body.x.toFixed(1)}px, ${body.y.toFixed(1)}px, 0) scale(${finalScale.toFixed(3)})`;
    el.style.opacity = finalOpacity.toFixed(3);
  };

  const applyEcho = (body: OrbitBody, cx: number, cy: number, w: number, h: number) => {
    const echo = echoRefs.current[body.id];
    if (!echo) return;
    if (body.dragging || body.depth < RESPAWN_START) {
      echo.style.opacity = "0";
      return;
    }
    const spawnD = ((body.depth - RESPAWN_START) / (1 - RESPAWN_START)) * RESPAWN_DEPTH;
    const proj = projectDepth(spawnD, w, h);
    const ex = cx + Math.cos(body.angle) * proj.rx - MASCOT_HALF;
    const ey = cy + Math.sin(body.angle) * proj.ry - MASCOT_HALF;
    echo.style.transform = `translate3d(${ex.toFixed(1)}px, ${ey.toFixed(1)}px, 0) scale(${proj.scale.toFixed(3)})`;
    echo.style.opacity = proj.opacity.toFixed(3);
  };

  const paintTrail = (
    idx: number,
    body: OrbitBody,
    cx: number,
    cy: number,
    w: number,
    h: number
  ) => {
    const pathEl = trailPathRefs.current[idx];
    const gradEl = trailGradRefs.current[idx];
    if (!pathEl) return;

    if (body.dragging || body.opacity < 0.04) {
      pathEl.setAttribute("opacity", "0");
      return;
    }

    const dir = orbitDirRef.current;
    let dStr = "";
    let x0 = cx;
    let y0 = cy;
    let xLast = cx;
    let yLast = cy;

    for (let k = 0; k < TRAIL_SAMPLES; k++) {
      const t = k / (TRAIL_SAMPLES - 1);
      const a = body.angle - dir * t * TRAIL_ANGLE_SPAN;
      const d = Math.max(0.02, body.depth - t * TRAIL_DEPTH_SPAN);
      const proj = projectDepth(d, w, h);
      const px = cx + Math.cos(a) * proj.rx;
      const py = cy + Math.sin(a) * proj.ry;
      if (k === 0) {
        x0 = px;
        y0 = py;
        dStr = `M ${px.toFixed(1)} ${py.toFixed(1)}`;
      } else {
        dStr += ` L ${px.toFixed(1)} ${py.toFixed(1)}`;
        if (k === TRAIL_SAMPLES - 1) {
          xLast = px;
          yLast = py;
        }
      }
    }

    pathEl.setAttribute("d", dStr);
    pathEl.setAttribute("opacity", (body.opacity * 0.85).toFixed(3));
    if (gradEl) {
      gradEl.setAttribute("x1", x0.toFixed(1));
      gradEl.setAttribute("y1", y0.toFixed(1));
      gradEl.setAttribute("x2", xLast.toFixed(1));
      gradEl.setAttribute("y2", yLast.toFixed(1));
    }
  };

  const placeOnOrbit = (body: OrbitBody, cx: number, cy: number, w: number, h: number) => {
    const proj = projectDepth(body.depth, w, h);
    body.x = cx + Math.cos(body.angle) * proj.rx - MASCOT_HALF;
    body.y = cy + Math.sin(body.angle) * proj.ry - MASCOT_HALF;
    body.scale = proj.scale;
    body.opacity = proj.opacity;
  };

  useEffect(() => {
    hoveredIdRef.current = hoveredId;
  }, [hoveredId]);

  useEffect(() => {
    lastScrollYRef.current = typeof window !== "undefined" ? window.scrollY : 0;

    const computeTunnelRings = () => {
      const arenaRect = arenaRef.current?.getBoundingClientRect();
      const w = arenaRect && arenaRect.width > 120 ? arenaRect.width : FALLBACK_WIDTH;
      const h = arenaRect && arenaRect.height > 120 ? arenaRect.height : FALLBACK_HEIGHT;
      arenaSizeRef.current = { w, h };

      const cx = w / 2;
      const cy = h / 2;

      if (orbitSvgRef.current) {
        orbitSvgRef.current.setAttribute("viewBox", `0 0 ${w} ${h}`);
      }

      const count = Math.max(1, orderedAgents.length);
      for (let idx = 0; idx < count; idx++) {
        // Exponential perspective tunnel rings: tiny & dim far inside, huge & clearer near edges
        const d = count > 1 ? 0.16 + (idx / (count - 1)) * 0.84 : 0.5;
        const proj = projectDepth(d, w, h);
        const ellipse = orbitEllipseRefs.current[idx];
        if (ellipse) {
          ellipse.setAttribute("cx", cx.toFixed(1));
          ellipse.setAttribute("cy", cy.toFixed(1));
          ellipse.setAttribute("rx", proj.rx.toFixed(1));
          ellipse.setAttribute("ry", proj.ry.toFixed(1));
        }
      }

      return { w, h, cx, cy };
    };

    const initial = computeTunnelRings();
    bodiesRef.current = orderedAgents.map((agent, idx) => {
      const spec = ORBIT_SPECS[idx % ORBIT_SPECS.length];
      const body: OrbitBody = {
        id: agent.id,
        angle: spec.angle,
        depth: spec.depth,
        angularSpeed: spec.angularSpeed,
        radialSpeed: spec.radialSpeed,
        x: 0,
        y: 0,
        scale: 1,
        opacity: 1,
        dragging: false,
      };
      placeOnOrbit(body, initial.cx, initial.cy, initial.w, initial.h);
      return body;
    });

    bodiesRef.current.forEach((body, idx) => {
      applyTransform(body);
      applyEcho(body, initial.cx, initial.cy, initial.w, initial.h);
      paintTrail(idx, body, initial.cx, initial.cy, initial.w, initial.h);
    });

    const handleResize = () => {
      const next = computeTunnelRings();
      bodiesRef.current.forEach((body, idx) => {
        if (!body.dragging) {
          placeOnOrbit(body, next.cx, next.cy, next.w, next.h);
          applyTransform(body);
        }
        applyEcho(body, next.cx, next.cy, next.w, next.h);
        paintTrail(idx, body, next.cx, next.cy, next.w, next.h);
      });
    };

    const handleScroll = () => {
      const currentY = window.scrollY;
      const signedDelta = currentY - lastScrollYRef.current;
      lastScrollYRef.current = currentY;
      if (signedDelta !== 0) {
        orbitDirRef.current = signedDelta > 0 ? 1 : -1;
        scrollVelocityRef.current = clamp(
          scrollVelocityRef.current + signedDelta * 0.055,
          -MAX_SCROLL_BOOST,
          MAX_SCROLL_BOOST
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

      // Decay scroll acceleration back to cruising speed in the last scroll direction
      scrollVelocityRef.current *= Math.exp(-SCROLL_DECAY_RATE * dt);
      if (Math.abs(scrollVelocityRef.current) < 0.01) scrollVelocityRef.current = 0;
      const signedMultiplier = orbitDirRef.current + scrollVelocityRef.current;
      const radialBoost = 1 + Math.abs(scrollVelocityRef.current) * 0.10;

      const { w, h } = arenaSizeRef.current;
      const cx = w / 2;
      const cy = h / 2;

      bodiesRef.current.forEach((body, idx) => {
        if (body.dragging || hoveredIdRef.current === body.id) {
          applyEcho(body, cx, cy, w, h);
          paintTrail(idx, body, cx, cy, w, h);
          return;
        }
        body.angle += body.angularSpeed * signedMultiplier * dt;
        body.depth += body.radialSpeed * radialBoost * dt;
        if (body.depth >= 1.0) {
          // Seamless wrap directly into the exact position/scale the respawn echo reached
          body.depth = RESPAWN_DEPTH + (body.depth - 1.0);
        }
        placeOnOrbit(body, cx, cy, w, h);
        applyTransform(body);
        applyEcho(body, cx, cy, w, h);
        paintTrail(idx, body, cx, cy, w, h);
      });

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
        // Snap angle & depth to the closest perspective spiral lane
        const { w, h } = arenaSizeRef.current;
        const cx = w / 2;
        const cy = h / 2;
        const dx = (body.x + MASCOT_HALF - cx) / Math.max(1, w * 0.55);
        const dy = (body.y + MASCOT_HALF - cy) / Math.max(1, h * 0.55);
        const rNorm = clamp(Math.hypot(dx, dy), 0.05, 1);
        body.depth = clamp(Math.pow(rNorm, 1 / 1.35), RESPAWN_DEPTH, 0.90);
        body.angle = Math.atan2(dy, dx);
        const proj = projectDepth(body.depth, w, h);
        body.scale = proj.scale;
        body.opacity = proj.opacity;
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
      className="relative flex min-h-[calc(100svh-3rem)] w-full flex-col items-center justify-center overflow-hidden bg-transparent px-6 py-10 md:min-h-[780px] md:px-14 md:py-12"
    >
      {/* Desktop solar-system orbit arena */}
      <div
        ref={arenaRef}
        data-testid="roaming-mascot-arena"
        className="pointer-events-none absolute inset-0 z-10 hidden md:block"
      >
        {/* Perspective tunnel rings + very subtle colored trailing arcs */}
        <svg
          ref={orbitSvgRef}
          data-testid="solar-orbit-tracks"
          aria-hidden="true"
          viewBox={`0 0 ${FALLBACK_WIDTH} ${FALLBACK_HEIGHT}`}
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <defs>
            {orderedAgents.map((agent) => {
              const accent = AGENT_METADATA[agent.id]?.accent ?? "#A8A8A4";
              return (
                <linearGradient
                  key={agent.id}
                  ref={(el) => {
                    trailGradRefs.current[orderedAgents.indexOf(agent)] = el;
                  }}
                  id={`orbit-trail-grad-${agent.id}`}
                  gradientUnits="userSpaceOnUse"
                  x1={FALLBACK_WIDTH / 2}
                  y1={FALLBACK_HEIGHT / 2}
                  x2={FALLBACK_WIDTH / 2}
                  y2={FALLBACK_HEIGHT / 2}
                >
                  <stop offset="0%" stopColor={accent} stopOpacity="0.48" />
                  <stop offset="100%" stopColor={accent} stopOpacity="0" />
                </linearGradient>
              );
            })}
          </defs>

          {orderedAgents.map((agent, idx) => {
            const d = orderedAgents.length > 1 ? 0.16 + (idx / (orderedAgents.length - 1)) * 0.84 : 0.5;
            const proj = projectDepth(d, FALLBACK_WIDTH, FALLBACK_HEIGHT);
            const ringOpacity = hoveredId === agent.id ? 0.30 : lerp(0.05, 0.15, d);
            return (
              <ellipse
                key={agent.id}
                ref={(el) => {
                  orbitEllipseRefs.current[idx] = el;
                }}
                data-orbit-ring={agent.id}
                cx={FALLBACK_WIDTH / 2}
                cy={FALLBACK_HEIGHT / 2}
                rx={proj.rx}
                ry={proj.ry}
                fill="none"
                stroke="#DCDCD8"
                strokeWidth="1"
                strokeOpacity={ringOpacity}
                strokeDasharray={idx % 2 === 0 ? "2 10" : "none"}
                className="transition-[stroke-opacity] duration-200"
              />
            );
          })}

          {orderedAgents.map((agent, idx) => (
            <path
              key={`${agent.id}-trail`}
              ref={(el) => {
                trailPathRefs.current[idx] = el;
              }}
              data-orbit-trail={agent.id}
              d={`M ${FALLBACK_WIDTH / 2} ${FALLBACK_HEIGHT / 2}`}
              fill="none"
              stroke={`url(#orbit-trail-grad-${agent.id})`}
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0"
            />
          ))}
        </svg>

        {/* Visual-only simultaneous respawn echoes emerging from the center (never duplicate links) */}
        {orderedAgents.map((agent) => (
          <div
            key={`${agent.id}-echo`}
            ref={(el) => {
              echoRefs.current[agent.id] = el;
            }}
            aria-hidden="true"
            style={{
              width: MASCOT_BOX,
              height: MASCOT_BOX,
              opacity: 0,
            }}
            className="pointer-events-none absolute left-0 top-0 z-10 flex items-center justify-center"
          >
            <img
              src={assetUrl(agent.mascotAsset)}
              alt=""
              draggable={false}
              decoding="async"
              className="pointer-events-none h-24 w-24 object-contain opacity-90 xl:h-28 xl:w-28"
            />
          </div>
        ))}

        {orderedAgents.map((agent, idx) => {
          const meta = AGENT_METADATA[agent.id] || {
            accent: "#A8A8A4",
            useFor: agent.roleSummary,
            avoid: "",
            floatClass: "agent-float-a",
            delay: "0s",
          };
          const isHovered = hoveredId === agent.id;
          const isDragging = draggingId === agent.id;
          const spec = ORBIT_SPECS[idx % ORBIT_SPECS.length];
          const initProj = projectDepth(spec.depth, FALLBACK_WIDTH, FALLBACK_HEIGHT);
          const initX = Math.round(FALLBACK_WIDTH / 2 + Math.cos(spec.angle) * initProj.rx - MASCOT_HALF);
          const initY = Math.round(FALLBACK_HEIGHT / 2 + Math.sin(spec.angle) * initProj.ry - MASCOT_HALF);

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
                transform: `translate3d(${initX}px, ${initY}px, 0) scale(${initProj.scale.toFixed(3)})`,
                opacity: initProj.opacity,
                zIndex: isDragging ? 40 : isHovered ? 30 : 20,
                width: MASCOT_BOX,
                height: MASCOT_BOX,
              }}
              className="mascot-roam-item group pointer-events-auto absolute left-0 top-0 flex cursor-grab flex-col items-center justify-center select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#4FA8A8] active:cursor-grabbing"
            >
              <span
                className={`hud-label pointer-events-none absolute -top-7 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-none bg-[#DCDCD8] px-2.5 py-1 font-bold text-[#121316] transition-all duration-150 ${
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

      {/* Soft radial readability vignette behind the centered hero stack */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[15] hidden bg-[radial-gradient(ellipse_38%_44%_at_50%_50%,rgba(18,19,22,0.82)_0%,rgba(18,19,22,0.42)_54%,transparent_78%)] md:block"
      />

      {/* Centered "Sun": AEGIS logo + wordmark + CTAs + metrics */}
      <div
        className="pointer-events-none relative z-20 mx-auto flex w-full max-w-[460px] flex-col items-center text-center"
      >
        <img
          src={assetUrl("AEGIS.png")}
          alt="AEGIS main emblem"
          fetchPriority="high"
          decoding="async"
          className="mb-3 h-36 w-36 object-contain drop-shadow-[0_12px_28px_rgba(18,19,22,0.5)] md:h-44 md:w-44"
        />
        <h1
          id="hero-aegis-wordmark"
          className="font-wordmark text-5xl font-extrabold tracking-[0.06em] text-[#DCDCD8] uppercase md:text-6xl lg:invisible"
        >
          AEGIS
        </h1>
        <p className="mt-4 max-w-md text-base leading-relaxed text-[rgba(220,220,216,0.58)] md:text-lg">
          Modular skills, isolated subagents, and right-sized workflow lanes for
          disciplined AI-assisted engineering.
        </p>

        <div className="pointer-events-auto mt-7 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
          <Link
            to="/guide"
            className="hud-label wb-cta inline-flex h-12 w-full items-center justify-center rounded-none px-6 text-[11px] font-semibold hover:-translate-y-0.5 hover:opacity-95 sm:w-auto"
          >
            Open Guide
          </Link>
          <Link
            to="/install"
            className="hud-label wb-btn inline-flex h-12 w-full items-center justify-center rounded-none px-6 text-[11px] text-[#DCDCD8] hover:-translate-y-0.5 sm:w-auto"
          >
            Install AEGIS
          </Link>
        </div>

        <div
          aria-label="Repository summary metrics"
          className="pointer-events-auto mt-8 grid w-full grid-cols-2 border-y border-[rgba(220,220,216,0.11)] sm:grid-cols-4 sm:divide-x sm:divide-[rgba(220,220,216,0.11)]"
        >
          <div className="border-r border-b border-[rgba(220,220,216,0.11)] px-3 py-3.5 sm:border-r-0 sm:border-b-0">
            <p className="font-display text-xl font-medium text-[#DCDCD8]">
              {catalog.totals.skillCount}
            </p>
            <p className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">Skills</p>
          </div>
          <div className="border-b border-[rgba(220,220,216,0.11)] px-3 py-3.5 sm:border-b-0">
            <p className="font-display text-xl font-medium text-[#DCDCD8]">
              {catalog.totals.subagentCount}
            </p>
            <p className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">Subagents</p>
          </div>
          <div className="border-r border-[rgba(220,220,216,0.11)] px-3 py-3.5 sm:border-r-0">
            <p className="font-display text-xl font-medium text-[#DCDCD8]">
              {lanes.length}
            </p>
            <p className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">Lanes</p>
          </div>
          <div className="px-3 py-3.5">
            <p className="font-mono-code text-xl font-medium text-[#DCDCD8]">
              ~{catalog.totals.indexTokenTotal.toLocaleString()}
            </p>
            <p className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">{indexPct}% of 128k</p>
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
              <span className="hud-label text-[9px] text-[#DCDCD8]">{agent.name}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
