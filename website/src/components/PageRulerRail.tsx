import { useCallback, useEffect, useRef, useState } from "react";

export interface RulerSection {
  id: string;
  number: string;
  label: string;
}

interface PageRulerRailProps {
  sections: RulerSection[];
}

const RAIL_WIDTH = 60;
const EDGE_PAD = 56;
const MAJOR_STEP = 5;
const TOTAL_TICKS = 100;

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

export function PageRulerRail({ sections }: PageRulerRailProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const [progress, setProgress] = useState(0);
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const updateScrollState = useCallback(() => {
    const doc = document.documentElement;
    const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
    const pct = maxScroll > 0 ? clamp01(window.scrollY / maxScroll) : 0;
    setProgress(pct);

    if (sections.length === 0) return;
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
  }, [sections]);

  useEffect(() => {
    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", updateScrollState);
    return () => {
      window.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", updateScrollState);
    };
  }, [updateScrollState]);

  const scrubToClientY = useCallback((clientY: number) => {
    const rect = railRef.current?.getBoundingClientRect();
    const top = rect ? rect.top + EDGE_PAD : EDGE_PAD;
    const span = rect ? Math.max(1, rect.height - EDGE_PAD * 2) : Math.max(1, window.innerHeight - EDGE_PAD * 2);
    const targetPct = clamp01((clientY - top) / span);
    const doc = document.documentElement;
    const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
    setProgress(targetPct);
    window.scrollTo({ top: targetPct * maxScroll, behavior: "auto" });
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    scrubToClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const span = Math.max(1, rect.height - EDGE_PAD * 2);
    const pct = clamp01((e.clientY - (rect.top + EDGE_PAD)) / span);
    setHoverPct(pct);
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

  const passedSections = sections.slice(0, activeIndex);
  const activeSection = sections[activeIndex];
  const queuedSections = sections.slice(activeIndex + 1);
  const pctValue = Math.round(progress * 100);

  return (
    <div className="pointer-events-none fixed inset-y-0 right-0 z-40 hidden lg:block">
      {/* Section links stack: top passed stack + bottom queue (both inside nav landmark) */}
      <nav aria-label="Sections">
        {passedSections.length > 0 && (
          <div className="pointer-events-auto fixed right-[66px] top-[64px] flex flex-col items-end gap-1">
            {passedSections.map((sec) => {
              const origIdx = sections.findIndex((s) => s.id === sec.id);
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => jumpToSection(sec.id, origIdx)}
                  className="hud-label rounded-none bg-[#121316]/75 px-1.5 py-0.5 text-[10px] text-[#94A3B8] backdrop-blur-md transition-colors hover:bg-[#F2F1EE] hover:text-[#0B0B0C]"
                >
                  {sec.number} {sec.label}
                </button>
              );
            })}
          </div>
        )}

        {queuedSections.length > 0 && (
          <div className="pointer-events-auto fixed bottom-6 right-[66px] flex flex-col items-end gap-1">
            {queuedSections.map((sec) => {
              const origIdx = sections.findIndex((s) => s.id === sec.id);
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => jumpToSection(sec.id, origIdx)}
                  className="hud-label rounded-none bg-[#121316]/75 px-1.5 py-0.5 text-[10px] text-[#94A3B8] backdrop-blur-md transition-colors hover:bg-[#F2F1EE] hover:text-[#0B0B0C]"
                >
                  {sec.number} {sec.label}
                </button>
              );
            })}
          </div>
        )}
      </nav>

      {activeSection && (
        <div
          aria-hidden="true"
          className="fixed right-[68px] flex items-center gap-1.5 bg-[#121316]/80 px-1.5 py-0.5 backdrop-blur-md"
          style={{
            top: `calc(${EDGE_PAD}px + ${progress * 100}% * 0.78)`,
          }}
        >
          <span className="hud-label text-[10px] font-bold text-[#D4A037]">
            {activeSection.number}
          </span>
          <span className="hud-label text-[10px] text-[#F2F1EE]">
            {activeSection.label}
          </span>
        </div>
      )}

      {/* Interactive 60px right-edge ruler scrubber */}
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
        onPointerLeave={() => {
          if (!draggingRef.current) setHoverPct(null);
        }}
        onKeyDown={handleKeyDown}
        style={{ width: RAIL_WIDTH }}
        className="pointer-events-auto fixed inset-y-0 right-0 flex cursor-crosshair flex-col justify-between border-l border-[#3B4656] bg-[#121316]/90 select-none backdrop-blur-sm focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4A037]"
      >
        <div className="relative h-full w-full">
          {Array.from({ length: TOTAL_TICKS + 1 }, (_, i) => {
            const isMajor = i % MAJOR_STEP === 0;
            const isTen = i % 10 === 0;
            const topStyle = `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${i / TOTAL_TICKS})`;
            return (
              <div
                key={i}
                style={{ top: topStyle }}
                className="pointer-events-none absolute right-0 flex items-center"
              >
                {isTen && (
                  <span className="font-mono-code mr-1.5 text-[9px] text-[#94A3B8]">
                    {String(i).padStart(2, "0")}
                  </span>
                )}
                <span
                  className={`block ${
                    isMajor ? "h-[1px] w-3.5 bg-[#94A3B8]/60" : "h-[1px] w-1.5 bg-[#3B4656]"
                  }`}
                />
              </div>
            );
          })}

          {/* Hover ghost cursor */}
          {hoverPct !== null && (
            <div
              style={{
                top: `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${hoverPct})`,
              }}
              className="pointer-events-none absolute right-0 left-0 flex items-center justify-end"
            >
              <span className="font-mono-code mr-1 bg-[#F2F1EE] px-1 text-[8px] font-bold text-[#0B0B0C]">
                {Math.round(hoverPct * 100)}
              </span>
              <span className="block h-[1px] flex-1 bg-[#F2F1EE]/60" />
            </div>
          )}

          {/* Live active scroll playhead */}
          <div
            style={{
              top: `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${progress})`,
            }}
            className="pointer-events-none absolute right-0 left-0 flex items-center"
          >
            <span className="block h-[2px] w-full bg-[#D4A037]" />
          </div>
        </div>
      </div>
    </div>
  );
}
