import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { catalog } from "../lib/catalog";

const DUMB_ZONE_DATA = [
  { util: 0, single: 95, aegis: 95 },
  { util: 15, single: 92, aegis: 91 },
  { util: 30, single: 84, aegis: 82 },
  { util: 38, single: 74, aegis: 93 },
  { util: 50, single: 58, aegis: 88 },
  { util: 65, single: 39, aegis: 80 },
  { util: 72, single: 31, aegis: 92 },
  { util: 85, single: 20, aegis: 85 },
  { util: 100, single: 14, aegis: 79 },
];

const PIPELINE_DATA = [
  { stage: "Intake", ungated: 20, aegis: 12 },
  { stage: "Design", ungated: 34, aegis: 16 },
  { stage: "Spec Gate", ungated: 52, aegis: 14 },
  { stage: "Build", ungated: 72, aegis: 22 },
  { stage: "Review", ungated: 86, aegis: 18 },
  { stage: "Merge", ungated: 95, aegis: 10 },
];

function fidelityLabel(val: number): string {
  if (val >= 80) return "High";
  if (val >= 45) return "Mid";
  return "Low";
}

function exposureLabel(val: number): string {
  if (val >= 70) return "High";
  if (val >= 35) return "Mid";
  return "Low";
}

export function PerformanceChartsRow() {
  const { indexTokenTotal, fullBodyTokenTotal, referenceContextWindow, skillCount } =
    catalog.totals;
  const ratio = (fullBodyTokenTotal / Math.max(1, indexTokenTotal)).toFixed(1);
  const indexPct = ((indexTokenTotal / referenceContextWindow) * 100).toFixed(2);
  const fullPct = ((fullBodyTokenTotal / referenceContextWindow) * 100).toFixed(1);
  const indexBarWidth = Math.max(6, Math.round((indexTokenTotal / fullBodyTokenTotal) * 100));

  return (
    <div className="px-6 py-8 md:px-14 md:py-10">
      <div
        data-testid="performance-charts-row"
        className="grid w-full grid-cols-1 gap-6 md:grid-cols-2 min-[1200px]:grid-cols-3"
      >
        {/* Chart 1: Smart Zone vs. Dumb Zone Curve */}
        <article className="tactile-card neu-surface flex flex-col justify-between gap-5 rounded-[20px] p-6 md:col-span-2 md:p-7 min-[1200px]:col-span-1">
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-lg font-bold text-[#F2F1EE]">
                Smart Zone vs. Dumb Zone Curve
              </h3>
              <span className="hud-label neu-pill shrink-0 rounded-full px-2.5 py-0.5 text-[9px] text-[#CBD5E1]">
                Conceptual Model
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[#94A3B8]">
              Shows how accuracy drops when a single chat fills past ~40% of its memory
              window.
            </p>
            <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[#CBD5E1]">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#1F9D8B]" />
                AEGIS Subagent Splitting
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#E06C75]" />
                Single Chat Agent
              </span>
            </div>
          </div>

          <div className="neu-well h-[268px] w-full rounded-xl p-3">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={DUMB_ZONE_DATA} margin={{ top: 12, right: 14, left: 10, bottom: 24 }}>
                <CartesianGrid stroke="#252E3E" strokeDasharray="3 3" vertical={false} />
                <ReferenceArea x1={0} x2={40} fill="#1F9D8B" fillOpacity={0.11} />
                <ReferenceArea x1={40} x2={100} fill="#E06C75" fillOpacity={0.11} />
                <ReferenceLine
                  x={40}
                  stroke="#E06C75"
                  strokeDasharray="4 4"
                  label={{ value: "~40% limit", fill: "#E06C75", fontSize: 10, position: "insideTopRight" }}
                />
                <XAxis
                  dataKey="util"
                  type="number"
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: "#94A3B8", fontSize: 10 }}
                  axisLine={{ stroke: "#3B4656" }}
                  label={{
                    value: "Context Window Used (%)",
                    position: "insideBottom",
                    offset: -14,
                    fill: "#CBD5E1",
                    fontSize: 11,
                  }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[20, 55, 90]}
                  tickFormatter={fidelityLabel}
                  tick={{ fill: "#94A3B8", fontSize: 10 }}
                  axisLine={{ stroke: "#3B4656" }}
                  label={{
                    value: "Reasoning Accuracy",
                    angle: -90,
                    position: "insideLeft",
                    offset: -2,
                    style: { textAnchor: "middle", fill: "#CBD5E1", fontSize: 11 },
                  }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#07090D",
                    borderColor: "rgba(255,255,255,0.1)",
                    borderRadius: "12px",
                    fontSize: "11px",
                    color: "#F2F1EE",
                  }}
                  labelFormatter={(label) => `Context used: ~${label}%`}
                  formatter={(value: number, name: string) => [
                    fidelityLabel(value),
                    name === "single" ? "Single Chat Agent" : "AEGIS Subagent Splitting",
                  ]}
                />
                <Line
                  type="monotone"
                  dataKey="single"
                  stroke="#E06C75"
                  strokeWidth={2.5}
                  dot={false}
                />
                <Line
                  type="linear"
                  dataKey="aegis"
                  stroke="#1F9D8B"
                  strokeWidth={2.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <p className="text-xs text-[#94A3B8]">
            Illustrative conceptual model — no fabricated benchmark percentages.
          </p>
        </article>

        {/* Chart 2: Progressive Disclosure Index Token Budget */}
        <article className="tactile-card neu-surface flex flex-col justify-between gap-5 rounded-[20px] p-6 md:p-7">
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-lg font-bold text-[#F2F1EE]">
                Progressive Disclosure Index Token Budget
              </h3>
              <span className="hud-label neu-pill shrink-0 rounded-full border-[#2DD4BF]/40 px-2.5 py-0.5 text-[9px] text-[#2DD4BF]">
                Measured Repo Metric
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[#94A3B8]">
              Compares reading only the index at startup vs. loading all {skillCount}{" "}
              SKILL.md files immediately.
            </p>
            <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[#CBD5E1]">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#1F9D8B]" />
                Index Only ({ratio}× smaller)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#64748B]" />
                Full Load Upfront
              </span>
            </div>
          </div>

          <div className="neu-well flex h-[268px] flex-col justify-between rounded-xl p-5">
            <p className="hud-label text-[9px] text-[#CBD5E1]">
              Y-Axis: Loading Strategy
            </p>

            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#F2F1EE]">Session-start index</span>
                  <span className="font-mono-code font-semibold text-[#1F9D8B]">
                    {indexTokenTotal.toLocaleString()} ({indexPct}%)
                  </span>
                </div>
                <div className="neu-inset h-7 w-full overflow-hidden rounded-lg">
                  <div
                    style={{ width: `${indexBarWidth}%` }}
                    className="h-7 rounded-lg bg-[#1F9D8B]"
                    aria-label={`Session index ${indexTokenTotal} tokens`}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#F2F1EE]">All {skillCount} full bodies</span>
                  <span className="font-mono-code text-[#CBD5E1]">
                    {fullBodyTokenTotal.toLocaleString()} ({fullPct}%)
                  </span>
                </div>
                <div className="neu-inset h-7 w-full overflow-hidden rounded-lg">
                  <div
                    className="h-7 w-full rounded-lg bg-[#64748B]"
                    aria-label={`Full load ${fullBodyTokenTotal} tokens`}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1 border-t border-white/[0.06] pt-3">
              <div className="flex items-center justify-between font-mono-code text-[10px] text-[#94A3B8]">
                <span>0</span>
                <span>10k</span>
                <span>20k</span>
                <span>30k</span>
              </div>
              <p className="text-center text-[11px] text-[#CBD5E1]">
                X-Axis: Token Cost at Session Start (of {(referenceContextWindow / 1000).toFixed(0)}k window)
              </p>
            </div>
          </div>

          <p className="text-xs text-[#94A3B8]">
            Computed at build time from repository markdown using{" "}
            <span className="font-mono-code text-[#F2F1EE]">validate_skills.py</span>.
          </p>
        </article>

        {/* Chart 3: Single Agent vs. AEGIS Gated Pipeline */}
        <article className="tactile-card neu-surface flex flex-col justify-between gap-5 rounded-[20px] p-6 md:p-7">
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-lg font-bold text-[#F2F1EE]">
                Single Agent vs. AEGIS Gated Pipeline
              </h3>
              <span className="hud-label neu-pill shrink-0 rounded-full px-2.5 py-0.5 text-[9px] text-[#CBD5E1]">
                Conceptual Model
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[#94A3B8]">
              Shows how early review gates stop mistakes from compounding toward merge.
            </p>
            <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[#CBD5E1]">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#E06C75]" />
                Ungated Single Agent
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#1F9D8B]" />
                AEGIS Gated Pipeline
              </span>
            </div>
          </div>

          <div className="neu-well h-[268px] w-full rounded-xl p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={PIPELINE_DATA} margin={{ top: 12, right: 10, left: 10, bottom: 24 }}>
                <CartesianGrid stroke="#252E3E" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="stage"
                  tick={{ fill: "#94A3B8", fontSize: 10 }}
                  axisLine={{ stroke: "#3B4656" }}
                  label={{
                    value: "Workflow Stage",
                    position: "insideBottom",
                    offset: -14,
                    fill: "#CBD5E1",
                    fontSize: 11,
                  }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[18, 52, 86]}
                  tickFormatter={exposureLabel}
                  tick={{ fill: "#94A3B8", fontSize: 10 }}
                  axisLine={{ stroke: "#3B4656" }}
                  label={{
                    value: "Rework & Defect Risk",
                    angle: -90,
                    position: "insideLeft",
                    offset: -2,
                    style: { textAnchor: "middle", fill: "#CBD5E1", fontSize: 11 },
                  }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#07090D",
                    borderColor: "rgba(255,255,255,0.1)",
                    borderRadius: "12px",
                    fontSize: "11px",
                    color: "#F2F1EE",
                  }}
                  formatter={(value: number, name: string) => [
                    exposureLabel(value),
                    name === "ungated" ? "Ungated Single Agent" : "AEGIS Gated Pipeline",
                  ]}
                />
                <Bar dataKey="ungated" fill="#E06C75" radius={[4, 4, 0, 0]} />
                <Bar dataKey="aegis" fill="#1F9D8B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <p className="text-xs text-[#94A3B8]">
            Early gates intercept flaws before merge rework compounds.
          </p>
        </article>
      </div>
    </div>
  );
}
