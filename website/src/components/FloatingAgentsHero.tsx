import { useEffect, useRef, useState, type CSSProperties } from "react";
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

// Normalized initial anchors around the perimeter (away from centered logo/CTAs)
const INITIAL_ANCHORS: Array<{ fx: number; fy: number; vx: number; vy: number }> = [
  { fx: 0.08, fy: 0.16, vx: 26, vy: 18 },
  { fx: 0.14, fy: 0.48, vx: -22, vy: 24 },
  { fx: 0.09, fy: 0.78, vx: 28, vy: -20 },
  { fx: 0.84, fy: 0.17, vx: -24, vy: 20 },
  { fx: 0.80, fy: 0.50, vx: 20, vy: -26 },
  { fx: 0.85, fy: 0.79, vx: -28, vy: -18 },
];

const MASCOT_BOX = 132;
const MASCOT_HALF = MASCOT_BOX / 2;
const FALLBACK_WIDTH = 1120;
const FALLBACK_HEIGHT = 720;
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

interface StarDef {
  x: number;
  y: number;
  size: number;
  color: string;
  minOp: number;
  maxOp: number;
  dur: number;
  delay: number;
  sparkle?: boolean;
}

// Deterministic pseudo-random starfield so renders are stable across SSR/tests
const STARFIELD: StarDef[] = Array.from({ length: 56 }, (_, i) => {
  const seedA = ((i * 37 + 13) % 97) / 97;
  const seedB = ((i * 53 + 29) % 89) / 89;
  const seedC = ((i * 19 + 7) % 31) / 31;
  const palette = ["#F2F1EE", "#F2F1EE", "#CBD5E1", "#60A5FA", "#D4A037", "#1F9D8B"];
  const color = palette[i % palette.length];
  const isSparkle = i === 6 || i === 23 || i === 44;
  return {
    x: Number((3 + seedA * 94).toFixed(2)),
    y: Number((4 + seedB * 92).toFixed(2)),
    size: isSparkle ? 8 : Number((1.1 + seedC * 1.7).toFixed(2)),
    color,
    minOp: Number((0.18 + (i % 4) * 0.06).toFixed(2)),
    maxOp: Number((0.68 + (i % 5) * 0.07).toFixed(2)),
    dur: Number((3.1 + (i % 7) * 0.65).toFixed(2)),
    delay: Number(((i * 0.43) % 5.5).toFixed(2)),
    sparkle: isSparkle,
  };
});

function SpaceBackdrop() {
  return (
    <div
      aria-hidden="true"
      data-testid="space-backdrop"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      {/* Deep-space nebula & atmospheric radial glows */}
      <div
        className="absolute inset-0"
        style={{
          background: [
            "radial-gradient(ellipse 60% 50% at 50% 48%, rgba(26, 33, 56, 0.55) 0%, transparent 65%)",
            "radial-gradient(circle at 18% 72%, rgba(31, 157, 139, 0.14) 0%, transparent 38%)",
            "radial-gradient(circle at 82% 22%, rgba(212, 160, 55, 0.13) 0%, transparent 36%)",
            "radial-gradient(circle at 72% 78%, rgba(96, 165, 250, 0.10) 0%, transparent 34%)",
            "radial-gradient(circle at 22% 18%, rgba(96, 165, 250, 0.09) 0%, transparent 30%)",
            "linear-gradient(180deg, #090a10 0%, #101219 52%, #121316 100%)",
          ].join(", "),
        }}
      />

      {/* Subtle concentric dashed orbital rings centered behind AEGIS emblem */}
      <svg
        viewBox="0 0 1200 800"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
      >
        <g fill="none" stroke="#94A3B8" strokeDasharray="3 10">
          <ellipse cx="600" cy="400" rx="260" ry="190" strokeOpacity="0.09" strokeWidth="1" />
          <ellipse cx="600" cy="400" rx="400" ry="270" strokeOpacity="0.07" strokeWidth="1" />
          <ellipse
            cx="600"
            cy="400"
            rx="540"
            ry="335"
            strokeOpacity="0.05"
            strokeWidth="1"
            transform="rotate(-8 600 400)"
          />
        </g>
      </svg>

      {/* Twinkling starfield */}
      {STARFIELD.map((star, idx) => {
        const style = {
          left: `${star.x}%`,
          top: `${star.y}%`,
          "--star-min-op": String(star.minOp),
          "--star-max-op": String(star.maxOp),
          "--twinkle-dur": `${star.dur}s`,
          "--twinkle-delay": `${star.delay}s`,
        } as CSSProperties;

        if (star.sparkle) {
          return (
            <svg
              key={idx}
              viewBox="0 0 16 16"
              width={star.size}
              height={star.size}
              style={style}
              className="space-star absolute"
            >
              <path
                d="M8 0 L9.4 6.6 L16 8 L9.4 9.4 L8 16 L6.6 9.4 L0 8 L6.6 6.6 Z"
                fill={star.color}
              />
            </svg>
          );
        }

        return (
          <span
            key={idx}
            style={{
              ...style,
              width: `${star.size}px`,
              height: `${star.size}px`,
              backgroundColor: star.color,
              boxShadow: star.size > 2.2 ? `0 0 6px ${star.color}88` : undefined,
            }}
            className="space-star absolute rounded-full"
          />
        );
      })}

      {/* Subtle occasional shooting stars */}
      <span
        style={
          {
            top: "18%",
            left: "70%",
            "--shoot-dur": "12s",
            "--shoot-delay": "1.5s",
          } as CSSProperties
        }
        className="space-shooting-star absolute h-px w-24 bg-gradient-to-l from-transparent via-[#F2F1EE]/60 to-[#F2F1EE]"
      />
      <span
        style={
          {
            top: "34%",
            left: "44%",
            "--shoot-dur": "16s",
            "--shoot-delay": "7s",
          } as CSSProperties
        }
        className="space-shooting-star absolute h-px w-20 bg-gradient-to-l from-transparent via-[#60A5FA]/50 to-[#F2F1EE]"
      />

      {/* Planet 1: Ringed gas giant (upper-right quadrant) */}
      <div
        style={{ "--planet-dur": "22s", "--planet-delay": "0s" } as CSSProperties}
        className="space-planet absolute right-[5%] top-[9%] opacity-75 sm:right-[7%] sm:top-[11%]"
      >
        <svg width="168" height="112" viewBox="0 0 168 112" className="overflow-visible">
          <defs>
            <radialGradient id="aegis-saturn-body" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#F2D28B" stopOpacity="0.85" />
              <stop offset="38%" stopColor="#B88730" stopOpacity="0.65" />
              <stop offset="75%" stopColor="#262936" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#0E1017" stopOpacity="0.98" />
            </radialGradient>
            <linearGradient id="aegis-saturn-ring" x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#D4A037" stopOpacity="0.06" />
              <stop offset="30%" stopColor="#F2D28B" stopOpacity="0.45" />
              <stop offset="68%" stopColor="#94A3B8" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#D4A037" stopOpacity="0.04" />
            </linearGradient>
          </defs>
          {/* Back ring arc */}
          <ellipse
            cx="84"
            cy="56"
            rx="74"
            ry="18"
            fill="none"
            stroke="url(#aegis-saturn-ring)"
            strokeWidth="7"
            transform="rotate(-18 84 56)"
            strokeDasharray="240 260"
            strokeDashoffset="240"
          />
          <circle cx="84" cy="56" r="32" fill="url(#aegis-saturn-body)" />
          {/* Atmospheric bands */}
          <ellipse cx="84" cy="48" rx="30" ry="5" fill="#F2F1EE" fillOpacity="0.06" />
          <ellipse cx="84" cy="61" rx="31" ry="6" fill="#0B0B0C" fillOpacity="0.25" />
          {/* Front ring arc */}
          <path
            d="M 12 79 A 74 18 -18 0 0 156 33"
            fill="none"
            stroke="url(#aegis-saturn-ring)"
            strokeWidth="7"
            strokeLinecap="round"
          />
          <path
            d="M 22 76 A 64 13 -18 0 0 146 36"
            fill="none"
            stroke="#F2F1EE"
            strokeOpacity="0.16"
            strokeWidth="1.2"
          />
        </svg>
      </div>

      {/* Planet 2: Teal-lit ice/crescent planet with faint orbital arc (lower-left quadrant) */}
      <div
        style={{ "--planet-dur": "19s", "--planet-delay": "-5s" } as CSSProperties}
        className="space-planet absolute bottom-[7%] left-[4%] opacity-75 sm:bottom-[9%] sm:left-[6%]"
      >
        <svg width="128" height="128" viewBox="0 0 128 128" className="overflow-visible">
          <defs>
            <radialGradient id="aegis-ice-planet" cx="28%" cy="26%" r="72%">
              <stop offset="0%" stopColor="#6CE5D1" stopOpacity="0.72" />
              <stop offset="40%" stopColor="#1F9D8B" stopOpacity="0.5" />
              <stop offset="78%" stopColor="#15212E" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#090C12" stopOpacity="0.98" />
            </radialGradient>
            <radialGradient id="aegis-ice-halo" cx="50%" cy="50%" r="50%">
              <stop offset="68%" stopColor="#1F9D8B" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#1F9D8B" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="64" cy="64" r="56" fill="url(#aegis-ice-halo)" />
          <ellipse
            cx="64"
            cy="64"
            rx="54"
            ry="20"
            fill="none"
            stroke="#1F9D8B"
            strokeOpacity="0.18"
            strokeWidth="1"
            strokeDasharray="4 6"
            transform="rotate(24 64 64)"
          />
          <circle cx="64" cy="64" r="34" fill="url(#aegis-ice-planet)" />
          {/* Orbiting tiny moon */}
          <circle cx="111" cy="78" r="3.5" fill="#CBD5E1" fillOpacity="0.75" />
        </svg>
      </div>

      {/* Planet 3: Small distant slate-blue moon/planet (upper-left quadrant) */}
      <div
        style={{ "--planet-dur": "24s", "--planet-delay": "-9s" } as CSSProperties}
        className="space-planet absolute left-[12%] top-[13%] opacity-65 sm:left-[16%] sm:top-[15%]"
      >
        <svg width="52" height="52" viewBox="0 0 52 52">
          <defs>
            <radialGradient id="aegis-blue-moon" cx="32%" cy="28%" r="70%">
              <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.82" />
              <stop offset="48%" stopColor="#3B5B8C" stopOpacity="0.58" />
              <stop offset="100%" stopColor="#111521" stopOpacity="0.96" />
            </radialGradient>
          </defs>
          <circle cx="26" cy="26" r="18" fill="url(#aegis-blue-moon)" />
          <circle cx="20" cy="22" r="2.2" fill="#0B0F1A" fillOpacity="0.28" />
          <circle cx="31" cy="29" r="3" fill="#0B0F1A" fillOpacity="0.22" />
        </svg>
      </div>
    </div>
  );
}

export function FloatingAgentsHero() {
  const arenaRef = useRef<HTMLDivElement | null>(null);
  const elRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const bodiesRef = useRef<RoamBody[]>([]);
  const hoveredIdRef = useRef<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickIdRef = useRef<string | null>(null);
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
  // Include any extra subagent defensively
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
    const arena = arenaRef.current;
    const measure = () => {
      if (!arena) return { w: FALLBACK_WIDTH, h: FALLBACK_HEIGHT };
      const rect = arena.getBoundingClientRect();
      return {
        w: rect.width > 120 ? rect.width : FALLBACK_WIDTH,
        h: rect.height > 120 ? rect.height : FALLBACK_HEIGHT,
      };
    };

    const initialSize = measure();
    arenaSizeRef.current = initialSize;

    bodiesRef.current = orderedAgents.map((agent, idx) => {
      const anchor = INITIAL_ANCHORS[idx % INITIAL_ANCHORS.length];
      const x = clamp(anchor.fx * initialSize.w - MASCOT_HALF * 0.4, 16, Math.max(16, initialSize.w - MASCOT_BOX - 16));
      const y = clamp(anchor.fy * initialSize.h - MASCOT_HALF * 0.4, 16, Math.max(16, initialSize.h - MASCOT_BOX - 16));
      return {
        id: agent.id,
        x,
        y,
        vx: anchor.vx,
        vy: anchor.vy,
        dragging: false,
      };
    });

    for (const body of bodiesRef.current) {
      applyTransform(body);
    }

    const handleResize = () => {
      const next = measure();
      arenaSizeRef.current = next;
      const maxX = Math.max(16, next.w - MASCOT_BOX - 16);
      const maxY = Math.max(16, next.h - MASCOT_BOX - 16);
      for (const body of bodiesRef.current) {
        body.x = clamp(body.x, 16, maxX);
        body.y = clamp(body.y, 16, maxY);
        applyTransform(body);
      }
    };

    window.addEventListener("resize", handleResize);

    if (prefersReducedMotion()) {
      return () => {
        window.removeEventListener("resize", handleResize);
      };
    }

    let rafId = 0;
    let lastTs = performance.now();

    const step = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const { w, h } = arenaSizeRef.current;
      const minX = 12;
      const minY = 20;
      const maxX = Math.max(minX, w - MASCOT_BOX - 12);
      const maxY = Math.max(minY, h - MASCOT_BOX - 20);

      // Soft exclusion ellipse around center wordmark/logo/CTAs
      const cx = w / 2;
      const cy = h / 2;
      const rx = Math.min(280, w * 0.25);
      const ry = Math.min(220, h * 0.30);

      const bodies = bodiesRef.current;

      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.dragging || hoveredIdRef.current === b.id) {
          continue;
        }

        // Advance position
        b.x += b.vx * dt;
        b.y += b.vy * dt;

        // Soft wall bounces
        if (b.x <= minX) {
          b.x = minX;
          b.vx = Math.abs(b.vx);
        } else if (b.x >= maxX) {
          b.x = maxX;
          b.vx = -Math.abs(b.vx);
        }
        if (b.y <= minY) {
          b.y = minY;
          b.vy = Math.abs(b.vy);
        } else if (b.y >= maxY) {
          b.y = maxY;
          b.vy = -Math.abs(b.vy);
        }

        // Gentle repulsion from centered AEGIS title zone
        const bcx = b.x + MASCOT_HALF;
        const bcy = b.y + MASCOT_HALF;
        const nx = (bcx - cx) / Math.max(1, rx);
        const ny = (bcy - cy) / Math.max(1, ry);
        const ellipseDist = Math.hypot(nx, ny);
        if (ellipseDist > 0 && ellipseDist < 1.15) {
          const push = (1.15 - ellipseDist) * 110 * dt;
          b.vx += (nx / ellipseDist) * push;
          b.vy += (ny / ellipseDist) * push;
        }

        // Soft mascot-to-mascot separation so they don't pile up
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

    rafId = window.requestAnimationFrame(step);

    return () => {
      window.removeEventListener("resize", handleResize);
      window.cancelAnimationFrame(rafId);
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
    const maxX = Math.max(12, w - MASCOT_BOX - 12);
    const maxY = Math.max(16, h - MASCOT_BOX - 16);
    body.x = clamp(drag.originX + dx, 12, maxX);
    body.y = clamp(drag.originY + dy, 16, maxY);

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
      id="agents"
      className="relative flex min-h-[92svh] w-full flex-col items-center justify-center overflow-hidden bg-[#121316] px-6 py-16 md:px-14"
    >
      {/* Deep-space backdrop: stars, nebula glows, orbital rings & planets */}
      <SpaceBackdrop />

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
          const initX = Math.round(anchor.fx * FALLBACK_WIDTH - MASCOT_HALF * 0.4);
          const initY = Math.round(anchor.fy * FALLBACK_HEIGHT - MASCOT_HALF * 0.4);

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
                style={{
                  filter:
                    isHovered || isDragging
                      ? `drop-shadow(0 18px 28px rgba(0, 0, 0, 0.6)) drop-shadow(0 0 22px ${meta.accent}55)`
                      : "drop-shadow(0 10px 18px rgba(0, 0, 0, 0.35))",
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
      <div className="pointer-events-none relative z-20 flex max-w-[520px] flex-col items-center text-center">
        <img
          src={assetUrl("AEGIS.png")}
          alt="AEGIS main emblem"
          className="mb-5 h-32 w-32 object-contain drop-shadow-[0_12px_32px_rgba(0,0,0,0.5)] md:h-36 md:w-36"
        />
        <p className="hud-label mb-4 border border-[#3B4656] bg-[#1A212B]/90 px-3.5 py-1.5 text-[#1F9D8B] backdrop-blur-sm">
          {catalog.totals.skillCount} Skills · {catalog.totals.subagentCount} Subagents ·{" "}
          {lanes.length} Lanes
        </p>
        <h1 className="font-display text-6xl font-bold tracking-[0.06em] text-[#F2F1EE] md:text-8xl">
          AEGIS
        </h1>
        <p className="mt-5 max-w-[440px] text-base leading-relaxed text-[#94A3B8] md:text-lg">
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
            className="hud-label w-full border border-[#3B4656] bg-[#1A212B] px-6 py-3.5 text-center text-[#F2F1EE] transition-all hover:-translate-y-0.5 hover:border-[#D4A037] sm:w-auto"
          >
            Install AEGIS
          </Link>
        </div>

        <div
          aria-label="Repository summary metrics"
          className="pointer-events-auto mt-10 grid w-full grid-cols-2 gap-px border border-[#3B4656] bg-[#3B4656] sm:grid-cols-4"
        >
          <div className="bg-[#1A212B]/95 px-4 py-3.5 backdrop-blur-sm">
            <p className="font-display text-xl font-bold text-[#F2F1EE]">
              {catalog.totals.skillCount}
            </p>
            <p className="hud-label text-[9px] text-[#94A3B8]">Skills</p>
          </div>
          <div className="bg-[#1A212B]/95 px-4 py-3.5 backdrop-blur-sm">
            <p className="font-display text-xl font-bold text-[#F2F1EE]">
              {catalog.totals.subagentCount}
            </p>
            <p className="hud-label text-[9px] text-[#94A3B8]">Subagents</p>
          </div>
          <div className="bg-[#1A212B]/95 px-4 py-3.5 backdrop-blur-sm">
            <p className="font-display text-xl font-bold text-[#F2F1EE]">
              {lanes.length}
            </p>
            <p className="hud-label text-[9px] text-[#94A3B8]">Lanes</p>
          </div>
          <div className="bg-[#1A212B]/95 px-4 py-3.5 backdrop-blur-sm">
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
