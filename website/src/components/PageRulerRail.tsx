import { useCallback, useEffect, useRef, useState } from "react";

export interface RulerSection {
  id: string;
  number: string;
  label: string;
}

interface PageRulerRailProps {
  sections: RulerSection[];
}

const RAIL_WIDTH = 76;
const EDGE_PAD = 56;
const MAJOR_STEP = 5;
const TOTAL_TICKS = 100;
const WAVE_SIGMA = 82;
const PROXIMITY_RADIUS = 240;
const FALLBACK_RAIL_HEIGHT = 800;

const CHAR_GAP_X = 9.5;
const CHAR_GAP_Y = 10.5;
const RULER_LANE_X = -12; // Just left of the right-edge ticks (inside viewport coords relative to button anchor at right-86px)
const TOP_DOCK_Y = 66;
const BOTTOM_PAD = 34;

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

function easeOutCubic(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function lerpColorGreenToWhite(t: number): string {
  // #2DD4BF (45, 212, 191) -> #F2F1EE (242, 241, 238)
  const r = Math.round(lerp(45, 242, t));
  const g = Math.round(lerp(212, 241, t));
  const b = Math.round(lerp(191, 238, t));
  return `rgb(${r}, ${g}, ${b})`;
}

function fallbackSectionPct(index: number, total: number): number {
  if (total <= 1) return 0.1;
  return 0.08 + (index / (total - 1)) * 0.82;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function PageRulerRail({ sections }: PageRulerRailProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const ghostTextRef = useRef<HTMLSpanElement>(null);
  const tickRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const tickLabelRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const wordRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const charRefs = useRef<Array<Array<HTMLSpanElement | null>>>([]);

  const draggingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const stateRef = useRef({
    progress: 0,
    hoverPct: null as number | null,
    hoverY: null as number | null,
    hoverStrength: 0,
    railHeight: FALLBACK_RAIL_HEIGHT,
    activeIndex: 0,
    positions: sections.map((_, i) => fallbackSectionPct(i, sections.length)),
  });

  const [activeIndex, setActiveIndex] = useState(0);

  const paintWave = useCallback(() => {
    rafRef.current = null;
    const st = stateRef.current;
    const vh = st.railHeight || window.innerHeight || FALLBACK_RAIL_HEIGHT;
    const spanPx = Math.max(1, vh - EDGE_PAD * 2);
    const reduced = prefersReducedMotion();

    // 1. Borderless macOS Dock wave ticks
    for (let i = 0; i <= TOTAL_TICKS; i++) {
      const el = tickRefs.current[i];
      if (!el) continue;
      const isMajor = i % MAJOR_STEP === 0;
      const tickPct = i / TOTAL_TICKS;
      const tickY = EDGE_PAD + spanPx * tickPct;
      const rawInfluence =
        st.hoverY !== null && st.hoverStrength > 0
          ? Math.exp(-Math.pow((tickY - st.hoverY) / WAVE_SIGMA, 2))
          : 0;
      const influence = rawInfluence * st.hoverStrength;
      const baseWidth = isMajor ? 14 : 7;
      const widthPx = baseWidth + influence * 46;
      const heightPx = 1 + influence * 2.2;
      const bgColor =
        influence > 0.78
          ? "#2DD4BF"
          : influence > 0.35
            ? "#F2F1EE"
            : influence > 0.14
              ? "#CBD5E1"
              : isMajor
                ? "rgba(203, 213, 225, 0.48)"
                : "rgba(148, 163, 184, 0.24)";

      el.style.width = `${widthPx.toFixed(1)}px`;
      el.style.height = `${heightPx.toFixed(2)}px`;
      el.style.backgroundColor = bgColor;
      el.setAttribute("data-influence", influence.toFixed(3));

      const labelEl = tickLabelRefs.current[i];
      if (labelEl) {
        labelEl.style.color = influence > 0.35 ? "#F2F1EE" : "rgba(148, 163, 184, 0.65)";
        labelEl.style.fontWeight = influence > 0.35 ? "700" : "400";
      }
    }

    // 2. Scroll-driven character-by-character kinetic section labels:
    //    Bottom-right horizontal green -> vertical along ruler -> top horizontal white title
    let queuedCount = 0;
    let dockedCount = 0;

    // Pre-pass to count queued/docked indices cleanly for tidy vertical stacking
    const stages: Array<"queued" | "ruler" | "docked"> = sections.map((_, idx) => {
      const sPct = st.positions[idx] ?? fallbackSectionPct(idx, sections.length);
      if (st.progress < sPct - 0.16) return "queued";
      if (st.progress > sPct + 0.14) return "docked";
      return "ruler";
    });

    for (let idx = 0; idx < sections.length; idx++) {
      const btn = wordRefs.current[idx];
      if (!btn) continue;
      const chars = sections[idx].label.split("");
      const charEls = charRefs.current[idx] ?? [];
      const sPct = st.positions[idx] ?? fallbackSectionPct(idx, sections.length);
      const stage = stages[idx];
      btn.setAttribute("data-kinetic-stage", stage);

      const wordLen = chars.length;
      const wordW = wordLen * CHAR_GAP_X;

      // Determine home vertical positions for bottom-right queue and top-right dock
      let queueRow = 0;
      if (stage === "queued") {
        // Count how many upcoming sections appear AFTER this one to stack bottom-up neatly
        for (let k = idx + 1; k < sections.length; k++) {
          if (stages[k] === "queued") queueRow++;
        }
        queuedCount++;
      }
      const queuedY = vh - BOTTOM_PAD - queueRow * 22;

      let dockRow = 0;
      if (stage === "docked") {
        dockRow = dockedCount;
        dockedCount++;
      }
      const dockedY = TOP_DOCK_Y + dockRow * 22;

      // Position button anchor at fixed top-right coordinate (left of ruler ticks); chars transform inside it
      btn.style.top = "0px";
      btn.style.right = "88px";

      // Approximate hover wave proximity to section checkpoint
      const checkpointY =
        stage === "queued"
          ? queuedY
          : stage === "docked"
            ? dockedY
            : EDGE_PAD + spanPx * sPct;
      const hoverBoost =
        st.hoverY !== null && st.hoverStrength > 0
          ? Math.exp(-Math.pow((checkpointY - st.hoverY) / WAVE_SIGMA, 2)) * st.hoverStrength
          : 0;

      // Scroll-normalized travel progress across this section:
      // tToRuler: 0 (queued bottom-right) -> 1 (vertical on ruler)
      // tRide:    0 (lower on ruler) -> 1 (top of ruler)
      // tToTop:   0 (vertical on ruler) -> 1 (horizontal white title at top)
      const tToRuler = clamp01((st.progress - (sPct - 0.16)) / 0.11);
      const tRide = clamp01((st.progress - (sPct - 0.06)) / 0.14);
      const tToTop = clamp01((st.progress - (sPct + 0.04)) / 0.11);

      const rulerBaseY = lerp(vh * 0.68, TOP_DOCK_Y + 46, easeOutCubic(tRide));

      // Keep button hitbox aligned to word's visual center for easy clicking
      const hitX = lerp(0, RULER_LANE_X, tToRuler * (1 - tToTop));
      const hitY = lerp(
        lerp(queuedY, rulerBaseY, easeOutCubic(tToRuler)),
        dockedY,
        easeOutCubic(tToTop)
      );
      btn.style.transform = `translate3d(${hitX.toFixed(1)}px, ${(hitY - 9).toFixed(1)}px, 0)`;

      // Animate every character individually with staggered peel delay
      for (let c = 0; c < wordLen; c++) {
        const span = charEls[c];
        if (!span) continue;

        if (reduced) {
          const rx = -(wordLen - 1 - c) * CHAR_GAP_X;
          span.style.transform = `translate3d(${rx.toFixed(1)}px, 0px, 0) rotate(0deg)`;
          span.style.color = stage === "docked" ? "#F2F1EE" : "#2DD4BF";
          span.style.opacity = "0.95";
          continue;
        }

        // Character peel stagger so letters peel one-by-one onto/off the ruler
        const stagger = wordLen > 1 ? (c / (wordLen - 1)) * 0.42 : 0;
        const cToRuler = easeOutCubic(clamp01((tToRuler - stagger * 0.6) / 0.55));
        const cToTop = easeOutCubic(clamp01((tToTop - stagger * 0.6) / 0.55));

        // 1. Horizontal queued position (right-aligned so text ends cleanly left of ruler)
        const qx = -(wordLen - 1 - c) * CHAR_GAP_X;
        const qy = 0;

        // 2. Vertical ruler column position (rotated -90deg along ruler axis)
        const rulerOffsetX = 18;
        const rx = rulerOffsetX;
        const ry = (wordLen - 1 - c) * CHAR_GAP_Y - (wordLen * CHAR_GAP_Y) / 2;

        // 3. Docked horizontal top title position (slightly bigger, crisp white)
        const dx = -(wordLen - 1 - c) * (CHAR_GAP_X * 1.12);
        const dy = 0;

        // Blend Queued -> Ruler -> Top Title per character
        const xMid = lerp(qx, rx, cToRuler);
        const yMid = lerp(qy, ry, cToRuler);
        const xFinal = lerp(xMid, dx, cToTop);
        const yFinal = lerp(yMid, dy, cToTop);
        const rotMid = lerp(0, -90, cToRuler);
        const rotFinal = lerp(rotMid, 0, cToTop);
        const scaleBase = lerp(lerp(1, 0.92, cToRuler), 1.16, cToTop);
        const scale = scaleBase + hoverBoost * 0.24;

        span.style.transform = `translate3d(${xFinal.toFixed(1)}px, ${yFinal.toFixed(1)}px, 0) rotate(${rotFinal.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
        span.style.color = lerpColorGreenToWhite(cToTop);
        span.style.opacity =
          stage === "docked"
            ? (0.72 + hoverBoost * 0.28).toFixed(2)
            : stage === "ruler"
              ? "1"
              : (0.85 + hoverBoost * 0.15).toFixed(2);
      }

      btn.style.width = `${Math.max(40, wordW + 12).toFixed(0)}px`;
    }

    // Keep unused variable quiet
    void queuedCount;

    // 3. Playhead & ARIA value
    if (playheadRef.current) {
      playheadRef.current.style.top = `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${st.progress})`;
    }
    if (railRef.current) {
      railRef.current.setAttribute("aria-valuenow", String(Math.round(st.progress * 100)));
    }

    // 4. Hover ghost cursor
    if (ghostRef.current) {
      if (st.hoverPct !== null && st.hoverStrength > 0.5) {
        ghostRef.current.style.display = "flex";
        ghostRef.current.style.top = `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${st.hoverPct})`;
        if (ghostTextRef.current) {
          ghostTextRef.current.textContent = String(Math.round(st.hoverPct * 100));
        }
      } else {
        ghostRef.current.style.display = "none";
      }
    }
  }, [sections]);

  const schedulePaint = useCallback(
    (immediate = false) => {
      if (immediate) {
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        paintWave();
        return;
      }
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(paintWave);
      }
    },
    [paintWave]
  );

  const measureAndSyncScroll = useCallback(() => {
    const st = stateRef.current;
    const rect = railRef.current?.getBoundingClientRect();
    st.railHeight =
      rect && rect.height > 0 ? rect.height : window.innerHeight || FALLBACK_RAIL_HEIGHT;

    const doc = document.documentElement;
    const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
    st.progress = maxScroll > 0 ? clamp01(window.scrollY / maxScroll) : 0;

    if (sections.length > 0) {
      st.positions = sections.map((sec, idx) => {
        if (maxScroll <= 0) return fallbackSectionPct(idx, sections.length);
        const el = document.getElementById(sec.id);
        if (!el) return fallbackSectionPct(idx, sections.length);
        const docTop = el.getBoundingClientRect().top + window.scrollY;
        return clamp01(docTop / maxScroll);
      });

      const flipLine = window.innerHeight * 0.25;
      let current = 0;
      for (let i = 0; i < sections.length; i++) {
        const el = document.getElementById(sections[i].id);
        if (el && el.getBoundingClientRect().top <= flipLine) {
          current = i;
        }
      }
      if (current !== st.activeIndex) {
        st.activeIndex = current;
        setActiveIndex(current);
      }
    }

    schedulePaint(true);
  }, [schedulePaint, sections]);

  useEffect(() => {
    stateRef.current.positions = sections.map((_, i) => fallbackSectionPct(i, sections.length));
    measureAndSyncScroll();
    const onScroll = () => measureAndSyncScroll();
    const onResize = () => measureAndSyncScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function" && document.body) {
      resizeObserver = new ResizeObserver(() => measureAndSyncScroll());
      resizeObserver.observe(document.body);
    }

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      resizeObserver?.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [measureAndSyncScroll, sections]);

  // Wide passive proximity trigger zone extending 240px from the right edge
  useEffect(() => {
    const handleWindowPointerMove = (e: PointerEvent | MouseEvent) => {
      if (draggingRef.current) return;
      const target = e.target as Node | null;
      if (target && (railRef.current?.contains(target) || navRef.current?.contains(target))) {
        return;
      }
      const vw = window.innerWidth;
      if (!vw || vw < 1024) return;
      const distFromRight = vw - e.clientX;
      const st = stateRef.current;
      if (distFromRight <= PROXIMITY_RADIUS && distFromRight >= -16) {
        const prox = clamp01(
          1 - Math.max(0, distFromRight - RAIL_WIDTH) / (PROXIMITY_RADIUS - RAIL_WIDTH)
        );
        const rect = railRef.current?.getBoundingClientRect();
        const top = rect ? rect.top : 0;
        const h = rect && rect.height > 0 ? rect.height : window.innerHeight || FALLBACK_RAIL_HEIGHT;
        st.railHeight = h;
        st.hoverY = e.clientY - top;
        st.hoverStrength = prox;
        st.hoverPct =
          distFromRight <= RAIL_WIDTH
            ? clamp01((st.hoverY - EDGE_PAD) / Math.max(1, h - EDGE_PAD * 2))
            : null;
        schedulePaint(false);
      } else if (st.hoverStrength !== 0) {
        st.hoverStrength = 0;
        st.hoverY = null;
        st.hoverPct = null;
        schedulePaint(false);
      }
    };

    const handleWindowPointerLeave = () => {
      if (!draggingRef.current && stateRef.current.hoverStrength !== 0) {
        stateRef.current.hoverStrength = 0;
        stateRef.current.hoverY = null;
        stateRef.current.hoverPct = null;
        schedulePaint(false);
      }
    };

    window.addEventListener("pointermove", handleWindowPointerMove, { passive: true });
    document.addEventListener("pointerleave", handleWindowPointerLeave);
    return () => {
      window.removeEventListener("pointermove", handleWindowPointerMove);
      document.removeEventListener("pointerleave", handleWindowPointerLeave);
    };
  }, [schedulePaint]);

  const getRelativeY = useCallback((clientY: number) => {
    const rect = railRef.current?.getBoundingClientRect();
    const top = rect ? rect.top : 0;
    const h =
      rect && rect.height > 0
        ? rect.height
        : stateRef.current.railHeight || window.innerHeight || FALLBACK_RAIL_HEIGHT;
    return { relY: clientY - top, height: h };
  }, []);

  const scrubToClientY = useCallback(
    (clientY: number) => {
      const { relY, height } = getRelativeY(clientY);
      const span = Math.max(1, height - EDGE_PAD * 2);
      const targetPct = clamp01((relY - EDGE_PAD) / span);
      const doc = document.documentElement;
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
      stateRef.current.progress = targetPct;
      window.scrollTo({ top: targetPct * maxScroll, behavior: "auto" });
      schedulePaint(true);
    },
    [getRelativeY, schedulePaint]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const { relY, height } = getRelativeY(e.clientY);
    stateRef.current.railHeight = height;
    stateRef.current.hoverY = relY;
    stateRef.current.hoverStrength = 1;
    stateRef.current.hoverPct = clamp01((relY - EDGE_PAD) / Math.max(1, height - EDGE_PAD * 2));
    scrubToClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { relY, height } = getRelativeY(e.clientY);
    const span = Math.max(1, height - EDGE_PAD * 2);
    stateRef.current.railHeight = height;
    stateRef.current.hoverY = relY;
    stateRef.current.hoverStrength = 1;
    stateRef.current.hoverPct = clamp01((relY - EDGE_PAD) / span);
    if (draggingRef.current) {
      scrubToClientY(e.clientY);
    } else {
      schedulePaint(true);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const doc = document.documentElement;
    const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
    if (e.key === "ArrowDown" || e.key === "PageDown") {
      e.preventDefault();
      window.scrollTo({ top: Math.min(maxScroll, window.scrollY + 180), behavior: "smooth" });
    } else if (e.key === "ArrowUp" || e.key === "PageUp") {
      e.preventDefault();
      window.scrollTo({ top: Math.max(0, window.scrollY - 180), behavior: "smooth" });
    } else if (e.key === "Home") {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (e.key === "End") {
      e.preventDefault();
      window.scrollTo({ top: maxScroll, behavior: "smooth" });
    }
  };

  const clearHover = () => {
    if (!draggingRef.current) {
      stateRef.current.hoverPct = null;
      stateRef.current.hoverY = null;
      stateRef.current.hoverStrength = 0;
      schedulePaint(true);
    }
  };

  const focusCheckpoint = (idx: number) => {
    const st = stateRef.current;
    const pct = st.positions[idx] ?? fallbackSectionPct(idx, sections.length);
    const spanPx = Math.max(1, st.railHeight - EDGE_PAD * 2);
    st.hoverY = EDGE_PAD + spanPx * pct;
    st.hoverStrength = 1;
    st.hoverPct = pct;
    schedulePaint(true);
  };

  const jumpToSection = (sectionId: string, index: number) => {
    stateRef.current.activeIndex = index;
    setActiveIndex(index);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div className="pointer-events-none fixed inset-y-0 right-0 z-40 hidden lg:block">
      {/* Scroll-driven character-by-character kinetic section labels */}
      <nav ref={navRef} aria-label="Sections">
        {sections.map((sec, idx) => {
          const isActive = idx === activeIndex;
          const chars = sec.label.split("");
          if (!charRefs.current[idx]) charRefs.current[idx] = [];
          return (
            <button
              key={sec.id}
              ref={(el) => {
                wordRefs.current[idx] = el;
              }}
              type="button"
              aria-label={`${sec.number} ${sec.label}`}
              aria-current={isActive ? "location" : undefined}
              data-checkpoint-id={sec.id}
              data-kinetic-stage="queued"
              onClick={() => jumpToSection(sec.id, idx)}
              onPointerEnter={() => focusCheckpoint(idx)}
              onPointerMove={() => focusCheckpoint(idx)}
              onPointerLeave={clearHover}
              onFocus={() => focusCheckpoint(idx)}
              onBlur={clearHover}
              style={{ top: "0px", right: "88px" }}
              className="pointer-events-auto fixed h-5 cursor-pointer bg-transparent text-right focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
            >
              {chars.map((ch, cIdx) => (
                <span
                  key={cIdx}
                  ref={(el) => {
                    charRefs.current[idx][cIdx] = el;
                  }}
                  style={{
                    position: "absolute",
                    right: 0,
                    top: 0,
                    display: "inline-block",
                    transformOrigin: "center center",
                    willChange: "transform, color, opacity",
                    color: "#2DD4BF",
                  }}
                  className="font-mono-code text-[11px] font-bold tracking-wider uppercase"
                >
                  {ch === " " ? "\u00A0" : ch}
                </span>
              ))}
            </button>
          );
        })}
      </nav>

      {/* Borderless interactive right-edge macOS Dock wave-magnification ruler */}
      <div
        ref={railRef}
        role="slider"
        tabIndex={0}
        aria-label="Page position"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={clearHover}
        onKeyDown={handleKeyDown}
        style={{ width: RAIL_WIDTH }}
        className="pointer-events-auto fixed inset-y-0 right-0 flex cursor-crosshair flex-col justify-between bg-transparent select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#2DD4BF]"
      >
        <div className="relative h-full w-full">
          {Array.from({ length: TOTAL_TICKS + 1 }, (_, i) => {
            const isMajor = i % MAJOR_STEP === 0;
            const isTen = i % 10 === 0;
            const tickPct = i / TOTAL_TICKS;
            const baseWidth = isMajor ? 14 : 7;
            const topStyle = `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${tickPct})`;

            return (
              <div
                key={i}
                style={{ top: topStyle }}
                className="pointer-events-none absolute right-0 flex -translate-y-1/2 items-center"
              >
                {isTen && (
                  <span
                    ref={(el) => {
                      tickLabelRefs.current[i] = el;
                    }}
                    className="font-mono-code mr-1.5 text-[9px] text-[#94A3B8]/65"
                  >
                    {String(i).padStart(2, "0")}
                  </span>
                )}
                <span
                  ref={(el) => {
                    tickRefs.current[i] = el;
                  }}
                  data-tick-index={i}
                  data-influence="0.000"
                  style={{
                    width: `${baseWidth}px`,
                    height: "1px",
                    backgroundColor: isMajor
                      ? "rgba(203, 213, 225, 0.48)"
                      : "rgba(148, 163, 184, 0.24)",
                  }}
                  className="wave-tick block"
                />
              </div>
            );
          })}

          {/* Hover ghost cursor */}
          <div
            ref={ghostRef}
            style={{ display: "none" }}
            className="pointer-events-none absolute right-0 left-0 -translate-y-1/2 items-center justify-end"
          >
            <span
              ref={ghostTextRef}
              className="font-mono-code mr-1 bg-[#F2F1EE] px-1 text-[8px] font-bold text-[#0B0B0C]"
            >
              0
            </span>
            <span className="block h-[1px] flex-1 bg-[#F2F1EE]/65" />
          </div>

          {/* Live active scroll playhead */}
          <div
            ref={playheadRef}
            style={{ top: `${EDGE_PAD}px` }}
            className="pointer-events-none absolute right-0 left-0 flex -translate-y-1/2 items-center"
          >
            <span className="block h-[2px] w-full bg-[#2DD4BF]" />
          </div>
        </div>
      </div>
    </div>
  );
}
