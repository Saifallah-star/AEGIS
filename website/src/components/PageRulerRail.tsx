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
  const draggingRef = useRef(false);

  const [progress, setProgress] = useState(0);
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);
  const [hoverStrength, setHoverStrength] = useState<number>(0);
  const [railHeight, setRailHeight] = useState<number>(FALLBACK_RAIL_HEIGHT);
  const [activeIndex, setActiveIndex] = useState(0);
  const [sectionPositions, setSectionPositions] = useState<number[]>(() =>
    sections.map((_, i) => fallbackSectionPct(i, sections.length))
  );

  const measureRailHeight = useCallback(() => {
    const rect = railRef.current?.getBoundingClientRect();
    const measured =
      rect && rect.height > 0 ? rect.height : window.innerHeight || FALLBACK_RAIL_HEIGHT;
    setRailHeight(measured);
    return measured;
  }, []);

  const updateScrollState = useCallback(() => {
    const doc = document.documentElement;
    const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
    const pct = maxScroll > 0 ? clamp01(window.scrollY / maxScroll) : 0;
    setProgress(pct);
    measureRailHeight();

    if (sections.length === 0) return;

    const nextPositions = sections.map((sec, idx) => {
      if (maxScroll <= 0) {
        return fallbackSectionPct(idx, sections.length);
      }
      const el = document.getElementById(sec.id);
      if (!el) return fallbackSectionPct(idx, sections.length);
      const docTop = el.getBoundingClientRect().top + window.scrollY;
      return clamp01(docTop / maxScroll);
    });
    setSectionPositions(nextPositions);

    const flipLine = window.innerHeight * 0.25;
    let current = 0;
    for (let i = 0; i < sections.length; i++) {
      const el = document.getElementById(sections[i].id);
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= flipLine) {
          current = i;
        }
      }
    }
    setActiveIndex(current);
  }, [measureRailHeight, sections]);

  useEffect(() => {
    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", updateScrollState);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function" && document.body) {
      resizeObserver = new ResizeObserver(() => updateScrollState());
      resizeObserver.observe(document.body);
    }

    return () => {
      window.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", updateScrollState);
      resizeObserver?.disconnect();
    };
  }, [updateScrollState]);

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
      if (distFromRight <= PROXIMITY_RADIUS && distFromRight >= -16) {
        const prox = clamp01(
          1 - Math.max(0, distFromRight - RAIL_WIDTH) / (PROXIMITY_RADIUS - RAIL_WIDTH)
        );
        const rect = railRef.current?.getBoundingClientRect();
        const top = rect ? rect.top : 0;
        const h = rect && rect.height > 0 ? rect.height : window.innerHeight || FALLBACK_RAIL_HEIGHT;
        const relY = e.clientY - top;
        setHoverY(relY);
        setHoverStrength(prox);
        setHoverPct(distFromRight <= RAIL_WIDTH ? clamp01((relY - EDGE_PAD) / Math.max(1, h - EDGE_PAD * 2)) : null);
      } else {
        setHoverStrength(0);
        setHoverY(null);
        setHoverPct(null);
      }
    };

    const handleWindowPointerLeave = () => {
      if (!draggingRef.current) {
        setHoverStrength(0);
        setHoverY(null);
        setHoverPct(null);
      }
    };

    window.addEventListener("pointermove", handleWindowPointerMove, { passive: true });
    document.addEventListener("pointerleave", handleWindowPointerLeave);
    return () => {
      window.removeEventListener("pointermove", handleWindowPointerMove);
      document.removeEventListener("pointerleave", handleWindowPointerLeave);
    };
  }, []);

  const getRelativeY = useCallback(
    (clientY: number) => {
      const rect = railRef.current?.getBoundingClientRect();
      const top = rect ? rect.top : 0;
      const h = rect && rect.height > 0 ? rect.height : railHeight || FALLBACK_RAIL_HEIGHT;
      return { relY: clientY - top, height: h };
    },
    [railHeight]
  );

  const scrubToClientY = useCallback((clientY: number) => {
    const rect = railRef.current?.getBoundingClientRect();
    const top = rect ? rect.top + EDGE_PAD : EDGE_PAD;
    const h = rect && rect.height > 0 ? rect.height : window.innerHeight || FALLBACK_RAIL_HEIGHT;
    const span = Math.max(1, h - EDGE_PAD * 2);
    const targetPct = clamp01((clientY - top) / span);
    const doc = document.documentElement;
    const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
    setProgress(targetPct);
    window.scrollTo({ top: targetPct * maxScroll, behavior: "auto" });
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const { relY, height } = getRelativeY(e.clientY);
    setHoverY(relY);
    setHoverStrength(1);
    setHoverPct(clamp01((relY - EDGE_PAD) / Math.max(1, height - EDGE_PAD * 2)));
    scrubToClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { relY, height } = getRelativeY(e.clientY);
    const span = Math.max(1, height - EDGE_PAD * 2);
    const pct = clamp01((relY - EDGE_PAD) / span);
    setHoverY(relY);
    setHoverStrength(1);
    setHoverPct(pct);
    if (height !== railHeight) {
      setRailHeight(height);
    }
    if (draggingRef.current) {
      scrubToClientY(e.clientY);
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

  const jumpToSection = (sectionId: string, index: number) => {
    setActiveIndex(index);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const clearHover = () => {
    if (!draggingRef.current) {
      setHoverPct(null);
      setHoverY(null);
      setHoverStrength(0);
    }
  };

  const spanPx = Math.max(1, railHeight - EDGE_PAD * 2);
  const pctValue = Math.round(progress * 100);

  return (
    <div className="pointer-events-none fixed inset-y-0 right-0 z-40 hidden lg:block">
      {/* Crisp white section checkpoint words aligned beside their ruler ticks */}
      <nav ref={navRef} aria-label="Sections">
        {sections.map((sec, idx) => {
          const pct = sectionPositions[idx] ?? fallbackSectionPct(idx, sections.length);
          const checkpointY = EDGE_PAD + spanPx * pct;
          const rawInfluence =
            hoverY !== null
              ? Math.exp(-Math.pow((checkpointY - hoverY) / WAVE_SIGMA, 2))
              : 0;
          const influence = rawInfluence * hoverStrength;
          const scale = 1 + 0.65 * influence;
          const shiftX = -(influence * 14);
          const isActive = idx === activeIndex;
          const highlighted = isActive || influence > 0.25;

          return (
            <button
              key={sec.id}
              type="button"
              aria-label={`${sec.number} ${sec.label}`}
              aria-current={isActive ? "location" : undefined}
              data-checkpoint-id={sec.id}
              data-wave-scale={scale.toFixed(3)}
              onClick={() => jumpToSection(sec.id, idx)}
              onPointerEnter={() => {
                setHoverY(checkpointY);
                setHoverStrength(1);
                setHoverPct(pct);
              }}
              onPointerMove={() => {
                setHoverY(checkpointY);
                setHoverStrength(1);
                setHoverPct(pct);
              }}
              onPointerLeave={clearHover}
              onFocus={() => {
                setHoverY(checkpointY);
                setHoverStrength(1);
                setHoverPct(pct);
              }}
              onBlur={clearHover}
              style={{
                top: `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${pct})`,
                transform: `translate3d(${shiftX.toFixed(1)}px, -50%, 0) scale(${scale.toFixed(3)})`,
              }}
              className="wave-checkpoint pointer-events-auto fixed right-[86px] flex cursor-pointer items-center gap-2 bg-[#0B0D13]/65 px-2 py-0.5 text-right backdrop-blur-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
            >
              <span
                className={`hud-label whitespace-nowrap text-[10px] tracking-[0.14em] text-[#F2F1EE] ${
                  highlighted ? "font-bold opacity-100" : "font-medium opacity-85"
                }`}
              >
                {sec.label}
              </span>
              <span
                aria-hidden="true"
                className={`block h-1.5 w-1.5 shrink-0 transition-colors ${
                  highlighted ? "bg-[#D4A037]" : "bg-[#F2F1EE]/65"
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
        aria-valuenow={pctValue}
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
            const tickY = EDGE_PAD + spanPx * tickPct;
            const rawInfluence =
              hoverY !== null
                ? Math.exp(-Math.pow((tickY - hoverY) / WAVE_SIGMA, 2))
                : 0;
            const influence = rawInfluence * hoverStrength;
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
            const topStyle = `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${tickPct})`;

            return (
              <div
                key={i}
                style={{ top: topStyle }}
                className="pointer-events-none absolute right-0 flex -translate-y-1/2 items-center"
              >
                {isTen && (
                  <span
                    className={`font-mono-code mr-1.5 text-[9px] transition-colors ${
                      influence > 0.35 ? "font-bold text-[#F2F1EE]" : "text-[#94A3B8]/80"
                    }`}
                  >
                    {String(i).padStart(2, "0")}
                  </span>
                )}
                <span
                  data-tick-index={i}
                  data-influence={influence.toFixed(3)}
                  style={{
                    width: `${widthPx.toFixed(1)}px`,
                    height: `${heightPx.toFixed(2)}px`,
                    backgroundColor: bgColor,
                  }}
                  className="wave-tick block"
                />
              </div>
            );
          })}

          {/* Hover ghost cursor */}
          {hoverPct !== null && hoverStrength > 0.5 && (
            <div
              style={{
                top: `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${hoverPct})`,
              }}
              className="pointer-events-none absolute right-0 left-0 flex -translate-y-1/2 items-center justify-end"
            >
              <span className="font-mono-code mr-1 bg-[#F2F1EE] px-1 text-[8px] font-bold text-[#0B0B0C]">
                {Math.round(hoverPct * 100)}
              </span>
              <span className="block h-[1px] flex-1 bg-[#F2F1EE]/65" />
            </div>
          )}

          {/* Live active scroll playhead */}
          <div
            style={{
              top: `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${progress})`,
            }}
            className="pointer-events-none absolute right-0 left-0 flex -translate-y-1/2 items-center"
          >
            <span className="block h-[2px] w-full bg-[#D4A037]" />
          </div>
        </div>
      </div>
    </div>
  );
}
