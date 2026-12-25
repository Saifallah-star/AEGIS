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

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

function fallbackSectionPct(index: number, total: number): number {
  if (total <= 1) return 0.1;
  return 0.08 + (index / (total - 1)) * 0.82;
}

export function PageRulerRail({ sections }: PageRulerRailProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const ghostTextRef = useRef<HTMLSpanElement>(null);
  const tickRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const tickLabelRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const checkpointRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const checkpointTextRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const checkpointDotRefs = useRef<(HTMLSpanElement | null)[]>([]);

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

  // Only React state for activeIndex so scrolling/hovering triggers ZERO re-renders per frame
  const [activeIndex, setActiveIndex] = useState(0);

  const paintWave = useCallback(() => {
    rafRef.current = null;
    const st = stateRef.current;
    const spanPx = Math.max(1, st.railHeight - EDGE_PAD * 2);

    // Update ticks directly in DOM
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
          ? "#D4A037"
          : influence > 0.35
            ? "#F2F1EE"
            : influence > 0.14
              ? "#CBD5E1"
              : isMajor
                ? "rgba(203, 213, 225, 0.58)"
                : "rgba(148, 163, 184, 0.32)";

      el.style.width = `${widthPx.toFixed(1)}px`;
      el.style.height = `${heightPx.toFixed(2)}px`;
      el.style.backgroundColor = bgColor;
      el.setAttribute("data-influence", influence.toFixed(3));

      const labelEl = tickLabelRefs.current[i];
      if (labelEl) {
        labelEl.style.color = influence > 0.35 ? "#F2F1EE" : "rgba(148, 163, 184, 0.8)";
        labelEl.style.fontWeight = influence > 0.35 ? "700" : "400";
      }
    }

    // Update section checkpoint words directly in DOM
    for (let idx = 0; idx < sections.length; idx++) {
      const btn = checkpointRefs.current[idx];
      if (!btn) continue;
      const pct = st.positions[idx] ?? fallbackSectionPct(idx, sections.length);
      const checkpointY = EDGE_PAD + spanPx * pct;
      const rawInfluence =
        st.hoverY !== null && st.hoverStrength > 0
          ? Math.exp(-Math.pow((checkpointY - st.hoverY) / WAVE_SIGMA, 2))
          : 0;
      const influence = rawInfluence * st.hoverStrength;
      const scale = 1 + 0.65 * influence;
      const shiftX = -(influence * 14);
      const highlighted = idx === st.activeIndex || influence > 0.25;

      btn.style.top = `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${pct})`;
      btn.style.transform = `translate3d(${shiftX.toFixed(1)}px, -50%, 0) scale(${scale.toFixed(3)})`;
      btn.setAttribute("data-wave-scale", scale.toFixed(3));

      const textEl = checkpointTextRefs.current[idx];
      if (textEl) {
        textEl.style.fontWeight = highlighted ? "700" : "500";
        textEl.style.opacity = highlighted ? "1" : "0.85";
      }
      const dotEl = checkpointDotRefs.current[idx];
      if (dotEl) {
        dotEl.style.backgroundColor = highlighted ? "#D4A037" : "rgba(242, 241, 238, 0.65)";
      }
    }

    // Update playhead & ARIA value
    if (playheadRef.current) {
      playheadRef.current.style.top = `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${st.progress})`;
    }
    if (railRef.current) {
      railRef.current.setAttribute("aria-valuenow", String(Math.round(st.progress * 100)));
    }

    // Update hover ghost cursor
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
      {/* Crisp white section checkpoint words aligned beside their ruler ticks */}
      <nav ref={navRef} aria-label="Sections">
        {sections.map((sec, idx) => {
          const pct = fallbackSectionPct(idx, sections.length);
          const isActive = idx === activeIndex;
          return (
            <button
              key={sec.id}
              ref={(el) => {
                checkpointRefs.current[idx] = el;
              }}
              type="button"
              aria-label={`${sec.number} ${sec.label}`}
              aria-current={isActive ? "location" : undefined}
              data-checkpoint-id={sec.id}
              data-wave-scale="1.000"
              onClick={() => jumpToSection(sec.id, idx)}
              onPointerEnter={() => focusCheckpoint(idx)}
              onPointerMove={() => focusCheckpoint(idx)}
              onPointerLeave={clearHover}
              onFocus={() => focusCheckpoint(idx)}
              onBlur={clearHover}
              style={{
                top: `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${pct})`,
                transform: "translate3d(0px, -50%, 0) scale(1)",
              }}
              className="wave-checkpoint pointer-events-auto fixed right-[86px] flex cursor-pointer items-center gap-2 bg-[#0B0D13]/88 px-2 py-0.5 text-right focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
            >
              <span
                ref={(el) => {
                  checkpointTextRefs.current[idx] = el;
                }}
                className={`hud-label whitespace-nowrap text-[10px] tracking-[0.14em] text-[#F2F1EE] ${
                  isActive ? "font-bold opacity-100" : "font-medium opacity-85"
                }`}
              >
                {sec.label}
              </span>
              <span
                ref={(el) => {
                  checkpointDotRefs.current[idx] = el;
                }}
                aria-hidden="true"
                className={`block h-1.5 w-1.5 shrink-0 ${
                  isActive ? "bg-[#D4A037]" : "bg-[#F2F1EE]/65"
                }`}
              />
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
        className="pointer-events-auto fixed inset-y-0 right-0 flex cursor-crosshair flex-col justify-between bg-transparent select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4A037]"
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
                    className="font-mono-code mr-1.5 text-[9px] text-[#94A3B8]/80"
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
                      ? "rgba(203, 213, 225, 0.58)"
                      : "rgba(148, 163, 184, 0.32)",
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
            <span className="block h-[2px] w-full bg-[#D4A037]" />
          </div>
        </div>
      </div>
    </div>
  );
}
