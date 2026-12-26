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
const LOCAL_WINDOW_TICKS = 10;
const WAVE_SIGMA = 82;
const FALLBACK_RAIL_HEIGHT = 800;

const CHAR_GAP_Y = 11.5;
const TRACKING_GAP = 1;
const SCALE_ACTIVE = 0.82;
const HERO_SCALE = 1.48;
const SCALE_QUEUED = 0.27;
const SCALE_RULER = 0.27;
const SCALE_PASSED = 0.24;
const SCALE_OVERVIEW = 0.34;
const OVERVIEW_MIN_GAP_Y = 30;
const CLOSE_BRIDGE_MS = 140;
const QUEUED_SPREAD = 0.31;
const PASSED_SPREAD = 0.28;
const MAX_PASSED_VISIBLE = 3;
const PASSED_STACK_TOP_Y = 58;
const PASSED_ROW_H = 15;
const PEEL_WINDOW_FRACTION = 0.42;
const BOTTOM_PAD = 32;
const QUEUE_ROW_H = 21;
const RULER_TEXT_RIGHT = 92;
const ACTIVE_TEXT_SHADOW = "0 2px 16px rgba(9, 11, 16, 0.92)";
const SUBTLE_TEXT_SHADOW = "0 1px 8px rgba(9, 11, 16, 0.85)";

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function lerpRgb(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number
): string {
  const r = Math.round(lerp(c1[0], c2[0], t));
  const g = Math.round(lerp(c1[1], c2[1], t));
  const b = Math.round(lerp(c1[2], c2[2], t));
  return `rgb(${r}, ${g}, ${b})`;
}

const COLOR_GREEN: [number, number, number] = [170, 170, 166]; // warm-neutral queued label
const COLOR_WHITE: [number, number, number] = [220, 220, 216]; // #DCDCD8
const COLOR_SLATE_LIGHT: [number, number, number] = [170, 170, 166]; // #AAAAA6
const COLOR_GRAY: [number, number, number] = [110, 110, 108]; // #6E6E6C

function fallbackSectionPct(index: number, total: number): number {
  if (total <= 1) return 0;
  return index / (total - 1);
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
  const scrimRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const viewportBoxRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const ghostTextRef = useRef<HTMLSpanElement>(null);
  const tickRowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const tickRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const tickLabelRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const wordRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const charRefs = useRef<Array<Array<HTMLSpanElement | null>>>([]);
  const charOffsetsRef = useRef<number[][]>([]);
  const wordWidthsRef = useRef<number[]>([]);

  const draggingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const lastTsRef = useRef<number>(0);

  const stateRef = useRef({
    targetProgress: 0,
    smoothProgress: 0,
    isOverviewOpen: false,
    overviewT: 0,
    hoveredSectionIdx: null as number | null,
    viewportRatio: 0.12,
    hoverPct: null as number | null,
    hoverY: null as number | null,
    hoverStrength: 0,
    railHeight: FALLBACK_RAIL_HEIGHT,
    activeIndex: 0,
    hasHeroWordmark: false,
    heroDocCenterX: 0,
    heroDocCenterY: 0,
    positions: sections.map((_, i) => fallbackSectionPct(i, sections.length)),
  });

  const [activeIndex, setActiveIndex] = useState(0);

  const measureCharOffsets = useCallback(() => {
    const nextOffsets: number[][] = [];
    const nextWidths: number[] = [];

    for (let idx = 0; idx < sections.length; idx++) {
      const chars = sections[idx].label.split("");
      const charEls = charRefs.current[idx] ?? [];
      const offsets = new Array<number>(chars.length);
      let acc = 0;

      for (let c = chars.length - 1; c >= 0; c--) {
        const span = charEls[c];
        const fallbackW = chars[c] === " " ? 13 : 26;
        const w = span && span.offsetWidth > 0 ? span.offsetWidth : fallbackW;
        offsets[c] = -acc;
        acc += w + TRACKING_GAP;
      }

      nextOffsets.push(offsets);
      nextWidths.push(Math.max(0, acc - TRACKING_GAP));
    }

    charOffsetsRef.current = nextOffsets;
    wordWidthsRef.current = nextWidths;
  }, [sections]);

  const paintFrame = useCallback(() => {
    const st = stateRef.current;
    const vh = st.railHeight || window.innerHeight || FALLBACK_RAIL_HEIGHT;
    const spanPx = Math.max(1, vh - EDGE_PAD * 2);
    const p = st.smoothProgress;
    const ov = easeInOutCubic(st.overviewT);
    const reduced = prefersReducedMotion();

    if (railRef.current) {
      railRef.current.setAttribute(
        "data-ruler-mode",
        st.overviewT >= 0.5 || st.isOverviewOpen ? "overview" : "scroll"
      );
    }

    // 1. Zoomed local scroll ruler (no hover) <-> compressed full 0-100 ruler (hover)
    const localStart = p * (TOTAL_TICKS - LOCAL_WINDOW_TICKS);
    const localEnd = localStart + LOCAL_WINDOW_TICKS;
    const visibleStart = lerp(localStart, 0, ov);
    const visibleEnd = lerp(localEnd, TOTAL_TICKS, ov);
    const visibleSpan = Math.max(1, visibleEnd - visibleStart);

    for (let i = 0; i <= TOTAL_TICKS; i++) {
      const rowEl = tickRowRefs.current[i];
      const el = tickRefs.current[i];
      if (!el) continue;
      const isMajor = i % MAJOR_STEP === 0;
      const norm = (i - visibleStart) / visibleSpan;
      const tickY = EDGE_PAD + spanPx * norm;

      if (rowEl) {
        rowEl.style.top = `${tickY.toFixed(1)}px`;
        rowEl.style.visibility = norm < -0.04 || norm > 1.04 ? "hidden" : "visible";
      }

      const rawInfluence =
        st.hoverY !== null && st.hoverStrength > 0
          ? Math.exp(-Math.pow((tickY - st.hoverY) / WAVE_SIGMA, 2))
          : 0;
      const influence = rawInfluence * st.hoverStrength;
      const baseWidth = isMajor ? 16 : 8;
      const widthPx = baseWidth + influence * 26;
      const heightPx = 1 + influence * 1.4;
      const bgColor =
        influence > 0.78
          ? "#4FA8A8"
          : influence > 0.35
            ? "#DCDCD8"
            : influence > 0.14
              ? "#AAAAA6"
              : isMajor
                ? "rgba(220, 220, 216, 0.65)"
                : "rgba(220, 220, 216, 0.35)";

      el.style.width = `${widthPx.toFixed(1)}px`;
      el.style.height = `${heightPx.toFixed(2)}px`;
      el.style.backgroundColor = bgColor;
      el.setAttribute("data-influence", influence.toFixed(3));

      const labelEl = tickLabelRefs.current[i];
      if (labelEl) {
        labelEl.style.color = influence > 0.35 ? "#DCDCD8" : "rgba(220, 220, 216, 0.72)";
        labelEl.style.fontWeight = influence > 0.35 ? "700" : "400";
      }
    }

    if (viewportBoxRef.current) {
      if (ov > 0.02) {
        const boxHeight = Math.max(24, spanPx * st.viewportRatio);
        const maxBoxOffset = Math.max(0, spanPx - boxHeight);
        const boxTop = EDGE_PAD + maxBoxOffset * p;
        viewportBoxRef.current.style.opacity = ov.toFixed(2);
        viewportBoxRef.current.style.top = `${boxTop.toFixed(1)}px`;
        viewportBoxRef.current.style.height = `${boxHeight.toFixed(1)}px`;
      } else {
        viewportBoxRef.current.style.opacity = "0";
      }
    }

    // 2. Exact 4-state end-first kinetic section choreography driven by real section windows:
    //    - Section 0 at top: "active" (native 32px white display title at top-right)
    //    - Upcoming sections: "queued" (small horizontal green stacked at bottom-right)
    //    - Transitioning section: u ∈ (0, 1) over the last ~42% before currPos:
    //        * 0..0.45: last character (closest to ruler) peels FIRST vertically onto ruler (bottom-to-top)
    //        * 0.45..1: vertical word glides up; last character unfolds FIRST into large top-right white title
    //    - Passed sections (i < active): small dim gray horizontal stack above the active title (capped at 3)
    const n = sections.length;
    const pos = st.positions;

    // Short initial scroll window for centered hero AEGIS -> top-right dock (well before Performance peels)
    const perfStart = pos[1] ?? fallbackSectionPct(1, n);
    const heroDockEnd = Math.min(0.055, Math.max(0.025, perfStart * 0.35));
    const heroDockProgress = st.hasHeroWordmark ? clamp01(p / Math.max(0.001, heroDockEnd)) : 1;

    if (scrimRef.current) {
      scrimRef.current.style.opacity = st.hasHeroWordmark
        ? Math.max(heroDockProgress, ov).toFixed(2)
        : "1";
    }

    // Determine exact transition progress u_i ∈ [0, 1] with adaptive window for short sections
    const uValues: number[] = sections.map((_, i) => {
      if (i === 0) return 1;
      const start = pos[i - 1] ?? fallbackSectionPct(i - 1, n);
      const end = Math.max(start + 0.001, pos[i] ?? fallbackSectionPct(i, n));
      const span = Math.max(0.001, end - start);
      const peelFraction = Math.min(0.85, Math.max(PEEL_WINDOW_FRACTION, 0.07 / span));
      const peelStart = end - span * peelFraction;
      return clamp01((p - peelStart) / Math.max(0.001, end - peelStart));
    });

    // Determine stage for each section based on u_i and next section's u_{i+1}
    const stages: Array<"queued" | "ruler" | "active" | "passed"> = sections.map((_, i) => {
      const ui = uValues[i];
      const uNext = i + 1 < n ? uValues[i + 1] : 0;
      if (i > 0 && ui <= 0.001) return "queued";
      if (i > 0 && ui > 0.001 && ui < 0.999) return "ruler";
      if (i + 1 < n && uNext >= 0.999) return "passed";
      return "active";
    });

    // Count queued & passed rows for tidy non-overlapping stacks
    const queuedIndices = stages
      .map((s, idx) => (s === "queued" ? idx : -1))
      .filter((idx) => idx >= 0);
    const passedIndices = stages
      .map((s, idx) => (s === "passed" ? idx : -1))
      .filter((idx) => idx >= 0);

    const visiblePassedCount = Math.min(MAX_PASSED_VISIBLE, passedIndices.length);
    const activeTitleY =
      PASSED_STACK_TOP_Y +
      visiblePassedCount * PASSED_ROW_H +
      (visiblePassedCount > 0 ? 28 : 24);

    // Collision-free Y positions for horizontal overview titles aligned with section positions
    const minOverviewY = EDGE_PAD + 14;
    const maxOverviewY = Math.max(minOverviewY, vh - EDGE_PAD - 14);
    const overviewYs = sections.map((_, i) =>
      Math.max(
        minOverviewY,
        Math.min(maxOverviewY, EDGE_PAD + spanPx * (pos[i] ?? fallbackSectionPct(i, n)))
      )
    );
    for (let i = 1; i < n; i++) {
      if (overviewYs[i] < overviewYs[i - 1] + OVERVIEW_MIN_GAP_Y) {
        overviewYs[i] = overviewYs[i - 1] + OVERVIEW_MIN_GAP_Y;
      }
    }
    if (n > 0 && overviewYs[n - 1] > maxOverviewY) {
      overviewYs[n - 1] = maxOverviewY;
      for (let i = n - 2; i >= 0; i--) {
        if (overviewYs[i] > overviewYs[i + 1] - OVERVIEW_MIN_GAP_Y) {
          overviewYs[i] = Math.max(minOverviewY, overviewYs[i + 1] - OVERVIEW_MIN_GAP_Y);
        }
      }
    }

    for (let idx = 0; idx < n; idx++) {
      const btn = wordRefs.current[idx];
      if (!btn) continue;
      const chars = sections[idx].label.split("");
      const charEls = charRefs.current[idx] ?? [];
      const wordLen = chars.length;
      const stage = stages[idx];
      const ui = uValues[idx];
      const uNext = idx + 1 < n ? uValues[idx + 1] : 0;

      let offsets = charOffsetsRef.current[idx];
      let wordW = wordWidthsRef.current[idx] ?? 0;
      if (!offsets || offsets.length !== wordLen) {
        offsets = new Array<number>(wordLen);
        let acc = 0;
        for (let c = wordLen - 1; c >= 0; c--) {
          offsets[c] = -acc;
          acc += (chars[c] === " " ? 13 : 26) + TRACKING_GAP;
        }
        wordW = Math.max(0, acc - TRACKING_GAP);
      }

      const isHeroFlight = idx === 0 && st.hasHeroWordmark && stage === "active";
      btn.setAttribute(
        "data-kinetic-stage",
        isHeroFlight && heroDockProgress < 0.98 ? "hero" : stage
      );
      btn.style.top = "0px";
      btn.style.right = `${RULER_TEXT_RIGHT}px`;

      const scrollHitboxScale =
        stage === "active"
          ? SCALE_ACTIVE
          : stage === "passed"
            ? PASSED_SPREAD
            : stage === "queued"
              ? QUEUED_SPREAD
              : lerp(QUEUED_SPREAD, SCALE_ACTIVE, clamp01((ui - 0.45) / 0.55));
      const hitboxScale = lerp(scrollHitboxScale, SCALE_OVERVIEW, ov);
      btn.style.width = `${Math.max(44, wordW * hitboxScale + 12).toFixed(0)}px`;

      // Compute anchor Y for button hitbox (departing "ruler" word launches from top of remaining queue)
      const queueOrder = queuedIndices.indexOf(idx);
      const rowsFromBottom =
        stage === "ruler"
          ? queuedIndices.length
          : queueOrder >= 0
            ? queuedIndices.length - 1 - queueOrder
            : 0;
      const queuedY = vh - BOTTOM_PAD - rowsFromBottom * QUEUE_ROW_H;

      const passedOrder = passedIndices.indexOf(idx);
      const hiddenPassedCount = Math.max(0, passedIndices.length - MAX_PASSED_VISIBLE);
      const isFadedOutPassed = stage === "passed" && passedOrder >= 0 && passedOrder < hiddenPassedCount;
      const visiblePassedSlot = Math.max(0, passedOrder - hiddenPassedCount);
      const passedY = PASSED_STACK_TOP_Y + visiblePassedSlot * PASSED_ROW_H;

      btn.style.pointerEvents =
        ov > 0.3
          ? "auto"
          : isFadedOutPassed || (isHeroFlight && heroDockProgress < 0.8)
            ? "none"
            : "auto";

      // Active section smoothly shrinks upward into the newest passed slot as next section arrives
      const nextPassedSlot = Math.min(MAX_PASSED_VISIBLE - 1, passedIndices.length);
      const activeTargetPassedY = PASSED_STACK_TOP_Y + nextPassedSlot * PASSED_ROW_H;
      const passFade = clamp01(uNext);
      const activeToPassedY = lerp(activeTitleY, activeTargetPassedY, easeInOutCubic(passFade));

      // Travel along ruler between bottom-right and top-right title dock
      const tToRuler = clamp01(ui / 0.45);
      const tRide = clamp01((ui - 0.12) / 0.64);
      const tToTitle = clamp01((ui - 0.45) / 0.55);
      const rulerStartY = Math.min(queuedY, vh - BOTTOM_PAD - 56);
      const rulerCenterY = lerp(rulerStartY, activeTitleY + 46, easeInOutCubic(tRide));

      let scrollBtnY = activeTitleY;
      let scrollBtnX = 0;
      if (stage === "queued") {
        scrollBtnY = queuedY;
      } else if (stage === "ruler") {
        scrollBtnY = lerp(
          lerp(queuedY, rulerCenterY, easeInOutCubic(tToRuler)),
          activeTitleY,
          easeInOutCubic(tToTitle)
        );
        scrollBtnX = lerp(0, 14, easeInOutCubic(tToRuler) * (1 - easeInOutCubic(tToTitle)));
      } else if (stage === "active") {
        scrollBtnY = activeToPassedY;
      } else {
        scrollBtnY = passedY;
      }

      const btnX = lerp(scrollBtnX, 0, ov);
      const btnY = lerp(scrollBtnY, overviewYs[idx], ov);

      // 42px display spans have vertical center at 21px from top of button
      btn.style.transform = `translate3d(${btnX.toFixed(1)}px, ${(btnY - 21).toFixed(1)}px, 0)`;

      const hoverBoost =
        st.hoverY !== null && st.hoverStrength > 0
          ? Math.exp(-Math.pow((btnY - st.hoverY) / WAVE_SIGMA, 2)) * st.hoverStrength
          : 0;

      const isHoveredRow = st.hoveredSectionIdx === idx;
      const isCurrentSection = idx === st.activeIndex;
      const overviewColorRgb: [number, number, number] = isHoveredRow
        ? COLOR_GREEN
        : isCurrentSection
          ? COLOR_WHITE
          : COLOR_SLATE_LIGHT;
      const overviewOpacity = isHoveredRow || isCurrentSection ? 1 : 0.88;

      const vw =
        document.documentElement.clientWidth || window.innerWidth || 1280;
      const btnRightViewportX = vw - RULER_TEXT_RIGHT;
      const heroWordRightOffsetX =
        st.heroDocCenterX + (wordW * HERO_SCALE) / 2 - btnRightViewportX;
      const currentScrollY = typeof window !== "undefined" ? window.scrollY : 0;
      const heroViewportY = Math.max(activeTitleY, st.heroDocCenterY - currentScrollY);
      const heroOffsetY = heroViewportY - activeTitleY;

      // Animate every character END-FIRST (last letter closest to ruler peels FIRST)
      for (let c = 0; c < wordLen; c++) {
        const span = charEls[c];
        if (!span) continue;

        const revIdx = wordLen - 1 - c; // 0 for LAST letter (closest to ruler), wordLen-1 for FIRST letter
        const ax = offsets[c] * SCALE_ACTIVE;
        const ay = 0;
        const qx = offsets[c] * QUEUED_SPREAD;
        const qy = 0;
        const px = offsets[c] * PASSED_SPREAD;
        const py = 0;
        const rx = 22;
        const ry = revIdx * CHAR_GAP_Y - (wordLen - 1) * CHAR_GAP_Y * 0.5;
        const overviewX = offsets[c] * SCALE_OVERVIEW;
        const overviewScale = SCALE_OVERVIEW + (isHoveredRow ? 0.04 : 0);

        let scrollX = ax;
        let scrollY = 0;
        let scrollRot = 0;
        let scrollScale = SCALE_ACTIVE;
        let scrollColorRgb: [number, number, number] = COLOR_WHITE;
        let scrollOpacity = 1;
        let scrollShadow = ACTIVE_TEXT_SHADOW;

        if (isHeroFlight && heroDockProgress < 1) {
          const charStagger = wordLen > 1 ? (revIdx / (wordLen - 1)) * 0.48 : 0;
          const cDock = reduced
            ? heroDockProgress >= 0.5
              ? 1
              : 0
            : easeInOutCubic(clamp01((heroDockProgress - charStagger) / 0.52));
          const heroCharX = heroWordRightOffsetX + offsets[c] * HERO_SCALE;
          scrollX = lerp(heroCharX, ax, cDock);
          scrollY = lerp(heroOffsetY, 0, cDock);
          scrollScale = lerp(HERO_SCALE, SCALE_ACTIVE, cDock);
          scrollRot = 0;
          scrollColorRgb = COLOR_WHITE;
          scrollOpacity = 1;
          scrollShadow = ACTIVE_TEXT_SHADOW;
        } else if (reduced) {
          scrollX = stage === "passed" ? px : stage === "active" ? ax : qx;
          scrollScale =
            stage === "passed" ? SCALE_PASSED : stage === "active" ? SCALE_ACTIVE : SCALE_QUEUED;
          scrollColorRgb =
            stage === "passed" ? COLOR_GRAY : stage === "active" ? COLOR_WHITE : COLOR_GREEN;
          scrollOpacity = isFadedOutPassed ? 0 : stage === "passed" ? 0.7 : 0.98;
          scrollShadow = stage === "active" ? ACTIVE_TEXT_SHADOW : SUBTLE_TEXT_SHADOW;
        } else {
          // End-first stagger: revIdx=0 (last character closest to ruler) starts immediately
          const stagger = wordLen > 1 ? (revIdx / (wordLen - 1)) * 0.46 : 0;
          const cToRuler = easeInOutCubic(clamp01((tToRuler - stagger * 0.72) / 0.52));
          const cToTitle = easeInOutCubic(clamp01((tToTitle - stagger * 0.72) / 0.52));

          if (stage === "passed") {
            scrollX = px;
            scrollY = py;
            scrollScale = SCALE_PASSED + hoverBoost * 0.04;
            scrollColorRgb = [
              Math.round(lerp(COLOR_GRAY[0], COLOR_WHITE[0], hoverBoost * 0.7)),
              Math.round(lerp(COLOR_GRAY[1], COLOR_WHITE[1], hoverBoost * 0.7)),
              Math.round(lerp(COLOR_GRAY[2], COLOR_WHITE[2], hoverBoost * 0.7)),
            ];
            scrollOpacity = isFadedOutPassed ? 0 : 0.64 + hoverBoost * 0.34;
            scrollShadow = SUBTLE_TEXT_SHADOW;
          } else if (stage === "active") {
            const tShrink = easeInOutCubic(clamp01((passFade - 0.15) / 0.75));
            scrollX = lerp(ax, px, tShrink);
            scrollY = lerp(ay, py, tShrink);
            scrollScale = lerp(SCALE_ACTIVE, SCALE_PASSED, tShrink) + hoverBoost * 0.03;
            scrollColorRgb = [
              Math.round(lerp(COLOR_WHITE[0], COLOR_GRAY[0], tShrink)),
              Math.round(lerp(COLOR_WHITE[1], COLOR_GRAY[1], tShrink)),
              Math.round(lerp(COLOR_WHITE[2], COLOR_GRAY[2], tShrink)),
            ];
            scrollOpacity = lerp(1, 0.68, tShrink);
            scrollShadow = tShrink < 0.5 ? ACTIVE_TEXT_SHADOW : SUBTLE_TEXT_SHADOW;
          } else if (stage === "queued") {
            scrollX = qx;
            scrollY = qy;
            scrollScale = SCALE_QUEUED + hoverBoost * 0.05;
            scrollColorRgb = [
              Math.round(lerp(COLOR_GREEN[0], COLOR_WHITE[0], hoverBoost * 0.3)),
              Math.round(lerp(COLOR_GREEN[1], COLOR_WHITE[1], hoverBoost * 0.3)),
              Math.round(lerp(COLOR_GREEN[2], COLOR_WHITE[2], hoverBoost * 0.3)),
            ];
            scrollOpacity = 0.9 + hoverBoost * 0.1;
            scrollShadow = SUBTLE_TEXT_SHADOW;
          } else {
            // Smooth end-first peel: queued -> vertical ruler -> active native 32px title
            const xMid = lerp(qx, rx, cToRuler);
            const yMid = lerp(qy, ry, cToRuler);
            scrollX = lerp(xMid, ax, cToTitle);
            scrollY = lerp(yMid, ay, cToTitle);
            const rotMid = lerp(0, -90, cToRuler);
            scrollRot = lerp(rotMid, 0, cToTitle);
            scrollScale =
              lerp(lerp(SCALE_QUEUED, SCALE_RULER, cToRuler), SCALE_ACTIVE, cToTitle) +
              hoverBoost * 0.03;
            scrollColorRgb = [
              Math.round(lerp(COLOR_GREEN[0], COLOR_WHITE[0], cToTitle)),
              Math.round(lerp(COLOR_GREEN[1], COLOR_WHITE[1], cToTitle)),
              Math.round(lerp(COLOR_GREEN[2], COLOR_WHITE[2], cToTitle)),
            ];
            scrollOpacity = 1;
            scrollShadow = cToTitle > 0.5 ? ACTIVE_TEXT_SHADOW : SUBTLE_TEXT_SHADOW;
          }
        }

        const x = lerp(scrollX, overviewX, ov);
        const y = lerp(scrollY, 0, ov);
        const rot = lerp(scrollRot, 0, ov);
        const scale = lerp(scrollScale, overviewScale, ov);
        const opacity = lerp(scrollOpacity, overviewOpacity, ov);
        span.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
        span.style.color = lerpRgb(scrollColorRgb, overviewColorRgb, ov);
        span.style.opacity = opacity.toFixed(2);
        span.style.textShadow = ov > 0.5 ? SUBTLE_TEXT_SHADOW : scrollShadow;
      }
    }

    // 3. Playhead & ARIA value
    if (playheadRef.current) {
      playheadRef.current.style.top = `calc(${EDGE_PAD}px + (100% - ${EDGE_PAD * 2}px) * ${p})`;
    }
    if (railRef.current) {
      railRef.current.setAttribute("aria-valuenow", String(Math.round(p * 100)));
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

  const tickRaf = useCallback(
    (ts: number) => {
      rafRef.current = null;
      const st = stateRef.current;
      const dt = lastTsRef.current > 0 ? Math.min(0.05, (ts - lastTsRef.current) / 1000) : 0.016;
      lastTsRef.current = ts;

      const targetOv = st.isOverviewOpen ? 1 : 0;
      const diff = st.targetProgress - st.smoothProgress;
      const ovDiff = targetOv - st.overviewT;
      if (prefersReducedMotion() || (Math.abs(diff) < 0.0005 && Math.abs(ovDiff) < 0.002)) {
        st.smoothProgress = st.targetProgress;
        st.overviewT = targetOv;
        paintFrame();
        lastTsRef.current = 0;
        return;
      }

      // Snappy frame-rate-independent smoothing for scroll progress and overview mode
      st.smoothProgress += diff * (1 - Math.exp(-28 * dt));
      st.overviewT += ovDiff * (1 - Math.exp(-16 * dt));
      paintFrame();
      rafRef.current = window.requestAnimationFrame(tickRaf);
    },
    [paintFrame]
  );

  const schedulePaint = useCallback(
    (immediate = false) => {
      if (immediate) {
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        stateRef.current.smoothProgress = stateRef.current.targetProgress;
        stateRef.current.overviewT = stateRef.current.isOverviewOpen ? 1 : 0;
        lastTsRef.current = 0;
        paintFrame();
        return;
      }
      if (rafRef.current === null) {
        lastTsRef.current = performance.now();
        rafRef.current = window.requestAnimationFrame(tickRaf);
      }
    },
    [paintFrame, tickRaf]
  );

  const measureAndSyncScroll = useCallback(
    (immediate = false) => {
      const st = stateRef.current;
      const rect = railRef.current?.getBoundingClientRect();
      st.railHeight =
        rect && rect.height > 0 ? rect.height : window.innerHeight || FALLBACK_RAIL_HEIGHT;

      const doc = document.documentElement;
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
      st.targetProgress = maxScroll > 0 ? clamp01(window.scrollY / maxScroll) : 0;
      st.viewportRatio =
        doc.scrollHeight > 0 ? Math.max(0.04, clamp01(window.innerHeight / doc.scrollHeight)) : 1;

      const heroEl = document.getElementById("hero-aegis-wordmark");
      if (heroEl) {
        st.hasHeroWordmark = true;
        const hRect = heroEl.getBoundingClientRect();
        const vw =
          document.documentElement.clientWidth || window.innerWidth || 1280;
        st.heroDocCenterX =
          hRect.width > 0 ? hRect.left + hRect.width / 2 : vw / 2;
        st.heroDocCenterY =
          hRect.height > 0
            ? hRect.top + window.scrollY + hRect.height / 2
            : Math.round((window.innerHeight || FALLBACK_RAIL_HEIGHT) * 0.44);
      } else {
        st.hasHeroWordmark = false;
      }

      if (sections.length > 0) {
        const vh = window.innerHeight || FALLBACK_RAIL_HEIGHT;
        const readingLine = vh * 0.42;
        const n = sections.length;
        const raw = sections.map((sec, idx) => {
          if (idx === 0) return 0;
          if (maxScroll <= 0) return fallbackSectionPct(idx, n);
          const el = document.getElementById(sec.id);
          if (!el) return fallbackSectionPct(idx, n);
          const docTop = el.getBoundingClientRect().top + window.scrollY;
          return clamp01((docTop - readingLine) / maxScroll);
        });
        const minGap = Math.min(0.06, 0.7 / Math.max(1, n));
        const pos = [...raw];
        pos[0] = 0;
        for (let i = n - 2; i >= 1; i--) {
          if (pos[i] > pos[i + 1] - minGap) {
            pos[i] = Math.max(0, pos[i + 1] - minGap);
          }
        }
        for (let i = 1; i < n; i++) {
          if (pos[i] < pos[i - 1] + minGap) {
            pos[i] = Math.min(1, pos[i - 1] + minGap);
          }
        }
        st.positions = pos;

        let current = 0;
        for (let i = 0; i < n; i++) {
          const el = document.getElementById(sections[i].id);
          if (el && el.getBoundingClientRect().top <= readingLine) {
            current = i;
          }
        }
        if (current !== st.activeIndex) {
          st.activeIndex = current;
          setActiveIndex(current);
        }
      }

      schedulePaint(immediate);
    },
    [schedulePaint, sections]
  );

  useEffect(() => {
    let active = true;
    stateRef.current.positions = sections.map((_, i) => fallbackSectionPct(i, sections.length));
    measureCharOffsets();
    measureAndSyncScroll(true);
    const onScroll = () => measureAndSyncScroll(false);
    const onResize = () => {
      measureCharOffsets();
      measureAndSyncScroll(true);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);

    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!active) return;
        measureCharOffsets();
        measureAndSyncScroll(true);
      });
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function" && document.body) {
      resizeObserver = new ResizeObserver(() => measureAndSyncScroll(true));
      resizeObserver.observe(document.body);
    }

    return () => {
      active = false;
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      resizeObserver?.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [measureAndSyncScroll, measureCharOffsets, sections]);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openOverview = useCallback(() => {
    clearCloseTimer();
    if (!stateRef.current.isOverviewOpen) {
      stateRef.current.isOverviewOpen = true;
    }
    schedulePaint(prefersReducedMotion());
  }, [clearCloseTimer, schedulePaint]);

  const scheduleCloseOverview = useCallback(() => {
    if (draggingRef.current) return;
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (draggingRef.current) return;
      stateRef.current.isOverviewOpen = false;
      stateRef.current.hoverPct = null;
      stateRef.current.hoverY = null;
      stateRef.current.hoverStrength = 0;
      stateRef.current.hoveredSectionIdx = null;
      schedulePaint(prefersReducedMotion());
    }, CLOSE_BRIDGE_MS);
  }, [clearCloseTimer, schedulePaint]);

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
      stateRef.current.targetProgress = targetPct;
      window.scrollTo({ top: targetPct * maxScroll, behavior: "auto" });
      schedulePaint(true);
    },
    [getRelativeY, schedulePaint]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    clearCloseTimer();
    stateRef.current.isOverviewOpen = true;
    const { relY, height } = getRelativeY(e.clientY);
    stateRef.current.railHeight = height;
    stateRef.current.hoverY = relY;
    stateRef.current.hoverStrength = 1;
    stateRef.current.hoverPct = clamp01((relY - EDGE_PAD) / Math.max(1, height - EDGE_PAD * 2));
    scrubToClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    openOverview();
    const { relY, height } = getRelativeY(e.clientY);
    const span = Math.max(1, height - EDGE_PAD * 2);
    stateRef.current.railHeight = height;
    stateRef.current.hoverY = relY;
    stateRef.current.hoverStrength = 1;
    stateRef.current.hoverPct = clamp01((relY - EDGE_PAD) / span);
    if (draggingRef.current) {
      scrubToClientY(e.clientY);
    } else {
      paintFrame();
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
    paintFrame();
  };

  const handleSectionPointerEnter = (idx: number) => {
    if (!stateRef.current.isOverviewOpen && stateRef.current.overviewT <= 0.1) return;
    clearCloseTimer();
    stateRef.current.hoveredSectionIdx = idx;
    focusCheckpoint(idx);
  };

  const handleSectionPointerLeave = () => {
    stateRef.current.hoveredSectionIdx = null;
    if (stateRef.current.isOverviewOpen) {
      scheduleCloseOverview();
    } else {
      clearHover();
    }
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
      {/* Soft top-right readability scrim behind the floating kinetic title */}
      <div
        ref={scrimRef}
        aria-hidden="true"
        data-testid="ruler-title-scrim"
        className="pointer-events-none fixed top-12 right-[76px] h-48 w-[28rem] bg-[radial-gradient(ellipse_at_top_right,rgba(18,19,22,0.9)_0%,rgba(18,19,22,0.52)_48%,transparent_76%)]"
      />

      {/* Scroll-driven end-first kinetic section labels */}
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
              data-kinetic-stage={idx === 0 ? "active" : "queued"}
              onClick={() => jumpToSection(sec.id, idx)}
              onPointerEnter={() => handleSectionPointerEnter(idx)}
              onPointerMove={() => handleSectionPointerEnter(idx)}
              onPointerLeave={handleSectionPointerLeave}
              onFocus={() => focusCheckpoint(idx)}
              onBlur={clearHover}
              style={{ top: "0px", right: `${RULER_TEXT_RIGHT}px` }}
              className="pointer-events-auto fixed h-11 cursor-pointer bg-transparent text-right focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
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
                    transformOrigin: "right center",
                    willChange: "transform, color, opacity",
                    color: idx === 0 ? "#DCDCD8" : "#AAAAA6",
                    textShadow: idx === 0 ? ACTIVE_TEXT_SHADOW : SUBTLE_TEXT_SHADOW,
                  }}
                  className="font-wordmark text-[42px] leading-none font-extrabold tracking-tight uppercase"
                >
                  {ch === " " ? "\u00A0" : ch}
                </span>
              ))}
            </button>
          );
        })}
      </nav>

      {/* Borderless interactive right-edge wave-magnification ruler */}
      <div
        ref={railRef}
        role="slider"
        tabIndex={0}
        aria-label="Page position"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
        data-ruler-mode="scroll"
        onPointerEnter={openOverview}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={scheduleCloseOverview}
        onKeyDown={handleKeyDown}
        style={{ width: RAIL_WIDTH }}
        className="pointer-events-auto fixed inset-y-0 right-0 flex cursor-crosshair flex-col justify-between border-l border-[rgba(220,220,216,0.11)] bg-transparent select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#4FA8A8]"
      >
        <div className="relative h-full w-full overflow-hidden">
          <div
            ref={viewportBoxRef}
            data-testid="ruler-viewport-box"
            style={{ opacity: 0, top: `${EDGE_PAD}px`, height: "48px" }}
            className="pointer-events-none absolute right-0 left-0 border-y border-[rgba(220,220,216,0.16)] bg-[rgba(220,220,216,0.05)]"
          />

          {Array.from({ length: TOTAL_TICKS + 1 }, (_, i) => {
            const isMajor = i % MAJOR_STEP === 0;
            const norm = i / LOCAL_WINDOW_TICKS;
            const baseWidth = isMajor ? 16 : 8;
            const topStyle = `${(EDGE_PAD + (FALLBACK_RAIL_HEIGHT - EDGE_PAD * 2) * norm).toFixed(1)}px`;

            return (
              <div
                key={i}
                ref={(el) => {
                  tickRowRefs.current[i] = el;
                }}
                style={{
                  top: topStyle,
                  visibility: norm < -0.04 || norm > 1.04 ? "hidden" : "visible",
                }}
                className="pointer-events-none absolute right-0 flex -translate-y-1/2 items-center"
              >
                {isMajor && (
                  <span
                    ref={(el) => {
                      tickLabelRefs.current[i] = el;
                    }}
                    className="font-mono-code mr-1.5 text-[10px] text-[rgba(220,220,216,0.72)]"
                  >
                    {String(i)}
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
                      ? "rgba(220, 220, 216, 0.65)"
                      : "rgba(220, 220, 216, 0.35)",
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
              className="font-mono-code mr-1 bg-[#DCDCD8] px-1 text-[8px] font-bold text-[#121316]"
            >
              0
            </span>
            <span className="block h-[1px] flex-1 bg-[#DCDCD8]/55" />
          </div>

          {/* Live active scroll playhead */}
          <div
            ref={playheadRef}
            style={{ top: `${EDGE_PAD}px` }}
            className="pointer-events-none absolute right-0 left-0 flex -translate-y-1/2 items-center"
          >
            <span className="block h-[2px] w-full bg-[#4FA8A8]" />
          </div>
        </div>
      </div>
    </div>
  );
}
