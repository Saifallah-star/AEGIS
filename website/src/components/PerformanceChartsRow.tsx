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
    <div
      data-testid="performance-charts-row"
      className="grid w-full grid-cols-1 gap-px bg-[#3B4656] md:grid-cols-2 min-[1200px]:grid-cols-3"
    >
      {/* Chart 1: Smart Zone vs. Dumb Zone Curve */}
      <article className="tactile-card flex flex-col justify-between gap-6 bg-[#11151E]/74 p-7 backdrop-blur-md hover:bg-[#171C28]/84 md:col-span-2 md:p-8 min-[1200px]:col-span-1">
        <div className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-display text-lg font-bold text-[#F2F1EE]">
              Smart Zone vs. Dumb Zone Curve
            </h3>
            <span className="hud-label shrink-0 border border-[#60A5FA] bg-[#1E3A5F] px-2 py-0.5 text-[9px] text-[#60A5FA]">
              Conceptual Model
            </span>
          </div>
          <p className="text-sm leading-relaxed text-[#94A3B8]">
            Qualitative reasoning fidelity vs. context-window utilization (~40% threshold)
          </p>
        </div>

        <div className="h-[240px] w-full border border-[#3B4656] bg-[#1A212B] p-3">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={DUMB_ZONE_DATA} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="#3B4656" strokeDasharray="3 3" vertical={false} />
              <ReferenceArea x1={0} x2={40} fill="#1F9D8B" fillOpacity={0.12} />
              <ReferenceArea x1={40} x2={100} fill="#E06C75" fillOpacity={0.12} />
              <ReferenceLine
                x={40}
                stroke="#E06C75"
                strokeDasharray="4 4"
                label={{ value: "~40%", fill: "#E06C75", fontSize: 10, position: "insideTopRight" }}
              />
              <XAxis
                dataKey="util"
                type="number"
                domain={[0, 100]}
                tickFormatter={(v) => `${v}%`}
                tick={{ fill: "#94A3B8", fontSize: 10 }}
                axisLine={{ stroke: "#3B4656" }}
              />
              <YAxis
                domain={[0, 100]}
                ticks={[20, 55, 90]}
                tickFormatter={fidelityLabel}
                tick={{ fill: "#94A3B8", fontSize: 10 }}
                axisLine={{ stroke: "#3B4656" }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#121316",
                  borderColor: "#3B4656",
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

        <div className="flex flex-col gap-1 text-xs">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span className="text-[#1F9D8B]">Teal: Subagent splitting resets context</span>
            <span className="text-[#E06C75]">Coral: Single chat degrades</span>
          </div>
          <p className="text-[#94A3B8]">
            Illustrative conceptual model — no fabricated benchmark percentages.
          </p>
        </div>
      </article>

      {/* Chart 2: Progressive Disclosure Index Token Budget */}
      <article className="tactile-card flex flex-col justify-between gap-6 bg-[#11151E]/74 p-7 backdrop-blur-md hover:bg-[#171C28]/84 md:p-8">
        <div className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-display text-lg font-bold text-[#F2F1EE]">
              Progressive Disclosure Index Token Budget
            </h3>
            <span className="hud-label shrink-0 border border-[#1F9D8B] bg-[#133834] px-2 py-0.5 text-[9px] text-[#1F9D8B]">
              Measured Repo Metric
            </span>
          </div>
          <p className="text-sm leading-relaxed text-[#94A3B8]">
            Session-start index vs. loading all {skillCount} SKILL.md bodies upfront
          </p>
        </div>

        <div className="flex h-[240px] flex-col justify-center gap-6 border border-[#3B4656] bg-[#1A212B] p-5">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#F2F1EE]">Session-start index</span>
              <span className="font-mono-code text-[#1F9D8B]">
                {indexTokenTotal.toLocaleString()} ({indexPct}%)
              </span>
            </div>
            <div className="h-6 w-full bg-[#2B3440]">
              <div
                style={{ width: `${indexBarWidth}%` }}
                className="h-6 bg-[#1F9D8B]"
                aria-label={`Session index ${indexTokenTotal} tokens`}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#F2F1EE]">All {skillCount} full bodies</span>
              <span className="font-mono-code text-[#94A3B8]">
                {fullBodyTokenTotal.toLocaleString()} ({fullPct}%)
              </span>
            </div>
            <div className="h-6 w-full bg-[#2B3440]">
              <div
                className="h-6 w-full bg-[#64748B]"
                aria-label={`Full load ${fullBodyTokenTotal} tokens`}
              />
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[#3B4656] pt-2.5 text-xs">
            <span className="font-mono-code text-[#94A3B8]">
              Ref: {referenceContextWindow.toLocaleString()} tokens
            </span>
            <span className="font-mono-code font-semibold text-[#1F9D8B]">
              {ratio}× smaller
            </span>
          </div>
        </div>

        <p className="text-xs text-[#94A3B8]">
          Computed at build time from repository markdown using{" "}
          <span className="font-mono-code text-[#F2F1EE]">validate_skills.py</span>.
        </p>
      </article>

      {/* Chart 3: Single Agent vs. AEGIS Gated Pipeline */}
      <article className="tactile-card flex flex-col justify-between gap-6 bg-[#11151E]/74 p-7 backdrop-blur-md hover:bg-[#171C28]/84 md:p-8">
        <div className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-display text-lg font-bold text-[#F2F1EE]">
              Single Agent vs. AEGIS Gated Pipeline
            </h3>
            <span className="hud-label shrink-0 border border-[#60A5FA] bg-[#1E3A5F] px-2 py-0.5 text-[9px] text-[#60A5FA]">
              Conceptual Model
            </span>
          </div>
          <p className="text-sm leading-relaxed text-[#94A3B8]">
            Qualitative rework &amp; defect exposure across workflow stages
          </p>
        </div>

        <div className="h-[240px] w-full border border-[#3B4656] bg-[#1A212B] p-3">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={PIPELINE_DATA} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="#3B4656" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="stage"
                tick={{ fill: "#94A3B8", fontSize: 10 }}
                axisLine={{ stroke: "#3B4656" }}
              />
              <YAxis
                domain={[0, 100]}
                ticks={[18, 52, 86]}
                tickFormatter={exposureLabel}
                tick={{ fill: "#94A3B8", fontSize: 10 }}
                axisLine={{ stroke: "#3B4656" }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#121316",
                  borderColor: "#3B4656",
                  fontSize: "11px",
                  color: "#F2F1EE",
                }}
                formatter={(value: number, name: string) => [
                  exposureLabel(value),
                  name === "ungated" ? "Ungated Single Agent" : "AEGIS Gated Pipeline",
                ]}
              />
              <Bar dataKey="ungated" fill="#E06C75" />
              <Bar dataKey="aegis" fill="#1F9D8B" />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="flex flex-col gap-1 text-xs">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span className="text-[#E06C75]">Coral: Ungated single agent</span>
            <span className="text-[#1F9D8B]">Teal: Goldfish Gate + TDD</span>
          </div>
          <p className="text-[#94A3B8]">
            Early gates intercept flaws before merge rework compounds.
          </p>
        </div>
      </article>
    </div>
  );
}
