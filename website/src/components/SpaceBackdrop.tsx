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
}

// Minimal, ultra-quiet neutral grain & hairline orbits matching the ArtCraft dark canvas.
const STARFIELD: StarDef[] = Array.from({ length: 28 }, (_, i) => {
  const seedA = ((i * 43 + 17) % 97) / 97;
  const seedB = ((i * 59 + 31) % 89) / 89;
  const seedC = ((i * 23 + 11) % 31) / 31;
  const palette = ["#DCDCD8", "#A8A8A4", "#7C7C78"];
  return {
    cx: Number((32 + seedA * 1136).toFixed(1)),
    cy: Number((32 + seedB * 736).toFixed(1)),
    r: Number((0.65 + seedC * 0.65).toFixed(2)),
    color: palette[i % palette.length],
    opacity: Number((0.08 + (i % 4) * 0.025).toFixed(3)),
    twinkle: i % 6 === 0,
    minOp: 0.06,
    maxOp: 0.18,
    dur: Number((5 + (i % 5) * 1.1).toFixed(2)),
    delay: Number(((i * 0.55) % 6).toFixed(2)),
  };
});

export function SpaceBackdrop() {
  return (
    <div
      aria-hidden="true"
      data-testid="space-backdrop"
      style={{ contain: "strict" }}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#121316]"
    >
      {/* Whisper-faint warm-neutral architectural orbital hairlines and sparse dust */}
      <svg
        viewBox="0 0 1200 800"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
      >
        <g fill="none" stroke="#DCDCD8" strokeDasharray="2 12">
          <ellipse cx="600" cy="400" rx="280" ry="200" strokeOpacity="0.035" strokeWidth="1" />
          <ellipse cx="600" cy="400" rx="430" ry="290" strokeOpacity="0.028" strokeWidth="1" />
          <ellipse
            cx="600"
            cy="400"
            rx="560"
            ry="355"
            strokeOpacity="0.02"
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
    </div>
  );
}
