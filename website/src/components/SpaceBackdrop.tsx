import type { CSSProperties } from "react";

interface StarDef {
  cx: number;
  cy: number;
  r: number;
  color: string;
  opacity: number;
  twinkle: boolean;
  minOp: number;
  maxOp: number;
  dur: number;
  delay: number;
  sparkle?: boolean;
}

// Deterministic starfield rendered inside ONE SVG (zero HTML box-shadow spam)
// Only 14 stars twinkle (opacity-only) for ultra-low paint cost.
const STARFIELD: StarDef[] = Array.from({ length: 64 }, (_, i) => {
  const seedA = ((i * 37 + 13) % 97) / 97;
  const seedB = ((i * 53 + 29) % 89) / 89;
  const seedC = ((i * 19 + 7) % 31) / 31;
  const palette = [
    "#F2F1EE",
    "#F2F1EE",
    "#E2E8F0",
    "#E2E8F0",
    "#CBD5E1",
    "#94A3B8",
    "#93C5FD",
    "#F2F1EE",
  ];
  const color = palette[i % palette.length];
  const isSparkle = i === 7 || i === 29 || i === 51;
  const twinkle = isSparkle || i % 5 === 0;
  return {
    cx: Number((24 + seedA * 1152).toFixed(1)),
    cy: Number((24 + seedB * 752).toFixed(1)),
    r: isSparkle ? 4 : Number((0.75 + seedC * 1.1).toFixed(2)),
    color,
    opacity: Number((0.35 + (i % 5) * 0.12).toFixed(2)),
    twinkle,
    minOp: Number((0.18 + (i % 4) * 0.06).toFixed(2)),
    maxOp: Number((0.72 + (i % 3) * 0.09).toFixed(2)),
    dur: Number((3.4 + (i % 6) * 0.7).toFixed(2)),
    delay: Number(((i * 0.37) % 5).toFixed(2)),
    sparkle: isSparkle,
  };
});

export function SpaceBackdrop() {
  return (
    <div
      aria-hidden="true"
      data-testid="space-backdrop"
      style={{ contain: "strict" }}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Lifted soft charcoal deep-space gradient tuned for Dark Neumorphism 2.0 */}
      <div
        className="absolute inset-0"
        style={{
          background: [
            "radial-gradient(ellipse 64% 52% at 50% 42%, rgba(22, 30, 48, 0.24) 0%, transparent 66%)",
            "radial-gradient(circle at 18% 76%, rgba(148, 163, 184, 0.04) 0%, transparent 38%)",
            "radial-gradient(circle at 82% 20%, rgba(147, 197, 253, 0.04) 0%, transparent 36%)",
            "radial-gradient(circle at 74% 80%, rgba(100, 116, 139, 0.045) 0%, transparent 34%)",
            "linear-gradient(180deg, #07090D 0%, #0B0D12 52%, #0E1118 100%)",
          ].join(", "),
        }}
      />

      {/* Single composite SVG for orbital rings + entire starfield */}
      <svg
        viewBox="0 0 1200 800"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full opacity-75"
      >
        <g fill="none" stroke="#CBD5E1" strokeDasharray="3 11">
          <ellipse cx="600" cy="400" rx="280" ry="200" strokeOpacity="0.065" strokeWidth="1" />
          <ellipse cx="600" cy="400" rx="430" ry="290" strokeOpacity="0.05" strokeWidth="1" />
          <ellipse
            cx="600"
            cy="400"
            rx="560"
            ry="355"
            strokeOpacity="0.04"
            strokeWidth="1"
            transform="rotate(-7 600 400)"
          />
        </g>

        <g>
          {STARFIELD.map((star, idx) => {
            const twinkleStyle = star.twinkle
              ? ({
                  "--star-min-op": String(star.minOp),
                  "--star-max-op": String(star.maxOp),
                  "--twinkle-dur": `${star.dur}s`,
                  "--twinkle-delay": `${star.delay}s`,
                } as CSSProperties)
              : undefined;

            if (star.sparkle) {
              return (
                <path
                  key={idx}
                  d={`M ${star.cx} ${star.cy - 4.5} L ${star.cx + 0.9} ${star.cy - 0.9} L ${star.cx + 4.5} ${star.cy} L ${star.cx + 0.9} ${star.cy + 0.9} L ${star.cx} ${star.cy + 4.5} L ${star.cx - 0.9} ${star.cy + 0.9} L ${star.cx - 4.5} ${star.cy} L ${star.cx - 0.9} ${star.cy - 0.9} Z`}
                  fill={star.color}
                  style={twinkleStyle}
                  className="space-star"
                />
              );
            }

            return (
              <circle
                key={idx}
                cx={star.cx}
                cy={star.cy}
                r={star.r}
                fill={star.color}
                opacity={star.twinkle ? undefined : star.opacity}
                style={twinkleStyle}
                className={star.twinkle ? "space-star" : undefined}
              />
            );
          })}
        </g>
      </svg>

      {/* Subtle occasional silver-white shooting stars */}
      <span
        style={
          {
            top: "16%",
            left: "72%",
            "--shoot-dur": "13s",
            "--shoot-delay": "1.5s",
          } as CSSProperties
        }
        className="space-shooting-star absolute h-px w-24 bg-gradient-to-l from-transparent via-[#E2E8F0]/55 to-[#F2F1EE]"
      />

      {/* Planet 1: Ringed obsidian-silver gas giant (upper-right quadrant) */}
      <div
        style={{ "--planet-dur": "22s", "--planet-delay": "0s" } as CSSProperties}
        className="space-planet absolute right-[5%] top-[9%] opacity-50 sm:right-[7%] sm:top-[11%]"
      >
        <svg width="176" height="118" viewBox="0 0 176 118" className="overflow-visible">
          <defs>
            <radialGradient id="aegis-saturn-body" cx="34%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#E2E8F0" stopOpacity="0.72" />
              <stop offset="36%" stopColor="#64748B" stopOpacity="0.58" />
              <stop offset="72%" stopColor="#1E2534" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#0B0D13" stopOpacity="0.98" />
            </radialGradient>
            <linearGradient id="aegis-saturn-ring" x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#94A3B8" stopOpacity="0.04" />
              <stop offset="30%" stopColor="#E2E8F0" stopOpacity="0.38" />
              <stop offset="68%" stopColor="#94A3B8" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#64748B" stopOpacity="0.04" />
            </linearGradient>
          </defs>
          <ellipse
            cx="88"
            cy="59"
            rx="78"
            ry="19"
            fill="none"
            stroke="url(#aegis-saturn-ring)"
            strokeWidth="7"
            transform="rotate(-17 88 59)"
            strokeDasharray="252 270"
            strokeDashoffset="252"
          />
          <circle cx="88" cy="59" r="34" fill="url(#aegis-saturn-body)" />
          <ellipse cx="88" cy="50" rx="31" ry="5" fill="#F2F1EE" fillOpacity="0.05" />
          <ellipse cx="88" cy="64" rx="32" ry="6" fill="#08090D" fillOpacity="0.3" />
          <path
            d="M 12 83 A 78 19 -17 0 0 164 35"
            fill="none"
            stroke="url(#aegis-saturn-ring)"
            strokeWidth="7"
            strokeLinecap="round"
          />
          <path
            d="M 22 80 A 67 14 -17 0 0 154 38"
            fill="none"
            stroke="#F2F1EE"
            strokeOpacity="0.14"
            strokeWidth="1.2"
          />
        </svg>
      </div>

      {/* Planet 2: Pale icy silver-slate planet with orbiting moon (lower-left quadrant) */}
      <div
        style={{ "--planet-dur": "19s", "--planet-delay": "-5s" } as CSSProperties}
        className="space-planet absolute bottom-[7%] left-[4%] opacity-50 sm:bottom-[9%] sm:left-[6%]"
      >
        <svg width="134" height="134" viewBox="0 0 134 134" className="overflow-visible">
          <defs>
            <radialGradient id="aegis-ice-planet" cx="28%" cy="26%" r="72%">
              <stop offset="0%" stopColor="#E2E8F0" stopOpacity="0.62" />
              <stop offset="38%" stopColor="#475569" stopOpacity="0.52" />
              <stop offset="76%" stopColor="#161C28" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#080A10" stopOpacity="0.98" />
            </radialGradient>
            <radialGradient id="aegis-ice-halo" cx="50%" cy="50%" r="50%">
              <stop offset="68%" stopColor="#94A3B8" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#94A3B8" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="67" cy="67" r="58" fill="url(#aegis-ice-halo)" />
          <ellipse
            cx="67"
            cy="67"
            rx="56"
            ry="20"
            fill="none"
            stroke="#CBD5E1"
            strokeOpacity="0.15"
            strokeWidth="1"
            strokeDasharray="4 7"
            transform="rotate(24 67 67)"
          />
          <circle cx="67" cy="67" r="35" fill="url(#aegis-ice-planet)" />
          <circle cx="116" cy="81" r="3.5" fill="#E2E8F0" fillOpacity="0.72" />
        </svg>
      </div>

      {/* Planet 3: Small cratered moon (upper-left quadrant) */}
      <div
        style={{ "--planet-dur": "24s", "--planet-delay": "-9s" } as CSSProperties}
        className="space-planet absolute left-[12%] top-[13%] opacity-40 sm:left-[16%] sm:top-[15%]"
      >
        <svg width="54" height="54" viewBox="0 0 54 54">
          <defs>
            <radialGradient id="aegis-slate-moon" cx="32%" cy="28%" r="70%">
              <stop offset="0%" stopColor="#CBD5E1" stopOpacity="0.72" />
              <stop offset="48%" stopColor="#475569" stopOpacity="0.54" />
              <stop offset="100%" stopColor="#0F131E" stopOpacity="0.96" />
            </radialGradient>
          </defs>
          <circle cx="27" cy="27" r="19" fill="url(#aegis-slate-moon)" />
          <circle cx="21" cy="22" r="2.2" fill="#080A10" fillOpacity="0.3" />
          <circle cx="32" cy="30" r="3.1" fill="#080A10" fillOpacity="0.24" />
        </svg>
      </div>
    </div>
  );
}
