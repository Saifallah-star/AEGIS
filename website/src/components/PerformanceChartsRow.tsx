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
        className="grid w-full grid-cols-1 gap-px border border-[rgba(220,220,216,0.11)] bg-[rgba(220,220,216,0.11)] md:grid-cols-2 min-[1200px]:grid-cols-3"
      >
        {/* Chart 1: Smart Zone vs. Dumb Zone Curve */}
        <article className="tactile-card flex flex-col justify-between gap-5 rounded-none bg-[#16171B] p-6 md:col-span-2 md:p-7 min-[1200px]:col-span-1">
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-xl font-medium tracking-[-0.02em] text-[#DCDCD8]">
                Smart Zone vs. Dumb Zone Curve
              </h3>
              <span className="hud-label wb-pill shrink-0 rounded-none px-2.5 py-0.5 text-[9px] text-[rgba(220,220,216,0.58)]">
                Conceptual Model
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[rgba(220,220,216,0.58)]">
              Shows how accuracy drops when a single chat fills past ~40% of its memory
              window.
            </p>
            <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[rgba(220,220,216,0.72)]">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#4FA8A8]" />
                AEGIS Subagent Splitting
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#686A70]" />
                Single Chat Agent
              </span>
            </div>
          </div>

          <div className="wb-well h-[268px] w-full rounded-none p-3">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={DUMB_ZONE_DATA} margin={{ top: 12, right: 14, left: 10, bottom: 24 }}>
                <CartesianGrid stroke="#222328" strokeDasharray="3 3" vertical={false} />
                <ReferenceArea x1={0} x2={40} fill="#4FA8A8" fillOpacity={0.05} />
                <ReferenceArea x1={40} x2={100} fill="#686A70" fillOpacity={0.05} />
                <ReferenceLine
                  x={40}
                  stroke="#7E7E7A"
                  strokeDasharray="4 4"
                  label={{ value: "~40% limit", fill: "#9A9A96", fontSize: 10, position: "insideTopRight" }}
                />
                <XAxis
                  dataKey="util"
                  type="number"
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: "#9A9A96", fontSize: 10 }}
                  axisLine={{ stroke: "#2E2F36" }}
                  label={{
                    value: "Context Window Used (%)",
                    position: "insideBottom",
                    offset: -14,
                    fill: "#AAAAA6",
                    fontSize: 11,
                  }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[20, 55, 90]}
                  tickFormatter={fidelityLabel}
                  tick={{ fill: "#9A9A96", fontSize: 10 }}
                  axisLine={{ stroke: "#2E2F36" }}
                  label={{
                    value: "Reasoning Accuracy",
                    angle: -90,
                    position: "insideLeft",
                    offset: -2,
                    style: { textAnchor: "middle", fill: "#AAAAA6", fontSize: 11 },
                  }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0E0F12",
                    borderColor: "rgba(220,220,216,0.16)",
                    borderRadius: "0px",
                    fontSize: "11px",
                    color: "#DCDCD8",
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
                  stroke="#686A70"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                />
                <Line
                  type="linear"
                  dataKey="aegis"
                  stroke="#4FA8A8"
                  strokeWidth={2.2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <p className="text-xs text-[rgba(220,220,216,0.48)]">
            Illustrative conceptual model — no fabricated benchmark percentages.
          </p>
        </article>

        {/* Chart 2: Progressive Disclosure Index Token Budget */}
        <article className="tactile-card flex flex-col justify-between gap-5 rounded-none bg-[#16171B] p-6 md:p-7">
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-xl font-medium tracking-[-0.02em] text-[#DCDCD8]">
                Progressive Disclosure Index Token Budget
              </h3>
              <span className="hud-label shrink-0 rounded-none border border-[rgba(220,220,216,0.2)] bg-[rgba(220,220,216,0.08)] px-2.5 py-0.5 text-[9px] text-[#DCDCD8]">
                Measured Repo Metric
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[rgba(220,220,216,0.58)]">
              Compares reading only the index at startup vs. loading all {skillCount}{" "}
              SKILL.md files immediately.
            </p>
            <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[rgba(220,220,216,0.72)]">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#4FA8A8]" />
                Index Only ({ratio}× smaller)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#686A70]" />
                Full Load Upfront
              </span>
            </div>
          </div>

          <div className="wb-well flex h-[268px] flex-col justify-between rounded-none p-5">
            <p className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">
              Y-Axis: Loading Strategy
            </p>

            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#DCDCD8]">Session-start index</span>
                  <span className="font-mono-code font-semibold text-[#DCDCD8]">
                    {indexTokenTotal.toLocaleString()} ({indexPct}%)
                  </span>
                </div>
                <div className="wb-inset h-7 w-full overflow-hidden rounded-none">
                  <div
                    style={{ width: `${indexBarWidth}%` }}
                    className="h-7 rounded-none bg-[#4FA8A8]"
                    aria-label={`Session index ${indexTokenTotal} tokens`}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#DCDCD8]">All {skillCount} full bodies</span>
                  <span className="font-mono-code text-[rgba(220,220,216,0.72)]">
                    {fullBodyTokenTotal.toLocaleString()} ({fullPct}%)
                  </span>
                </div>
                <div className="wb-inset h-7 w-full overflow-hidden rounded-none">
                  <div
                    className="h-7 w-full rounded-none bg-[#686A70]"
                    aria-label={`Full load ${fullBodyTokenTotal} tokens`}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1 border-t border-[rgba(220,220,216,0.11)] pt-3">
              <div className="flex items-center justify-between font-mono-code text-[10px] text-[rgba(220,220,216,0.48)]">
                <span>0</span>
                <span>10k</span>
                <span>20k</span>
                <span>30k</span>
              </div>
              <p className="text-center text-[11px] text-[rgba(220,220,216,0.58)]">
                X-Axis: Token Cost at Session Start (of {(referenceContextWindow / 1000).toFixed(0)}k window)
              </p>
            </div>
          </div>

          <p className="text-xs text-[rgba(220,220,216,0.48)]">
            Computed at build time from repository markdown using{" "}
            <span className="font-mono-code text-[#DCDCD8]">validate_skills.py</span>.
          </p>
        </article>

        {/* Chart 3: Single Agent vs. AEGIS Gated Pipeline */}
        <article className="tactile-card flex flex-col justify-between gap-5 rounded-none bg-[#16171B] p-6 md:p-7">
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-xl font-medium tracking-[-0.02em] text-[#DCDCD8]">
                Single Agent vs. AEGIS Gated Pipeline
              </h3>
              <span className="hud-label wb-pill shrink-0 rounded-none px-2.5 py-0.5 text-[9px] text-[rgba(220,220,216,0.58)]">
                Conceptual Model
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[rgba(220,220,216,0.58)]">
              Shows how early review gates stop mistakes from compounding toward merge.
            </p>
            <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[rgba(220,220,216,0.72)]">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#686A70]" />
                Ungated Single Agent
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#4FA8A8]" />
                AEGIS Gated Pipeline
              </span>
            </div>
          </div>

          <div className="wb-well h-[268px] w-full rounded-none p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={PIPELINE_DATA} margin={{ top: 12, right: 10, left: 10, bottom: 24 }}>
                <CartesianGrid stroke="#222328" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="stage"
                  tick={{ fill: "#9A9A96", fontSize: 10 }}
                  axisLine={{ stroke: "#2E2F36" }}
                  label={{
                    value: "Workflow Stage",
                    position: "insideBottom",
                    offset: -14,
                    fill: "#AAAAA6",
                    fontSize: 11,
                  }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[18, 52, 86]}
                  tickFormatter={exposureLabel}
                  tick={{ fill: "#9A9A96", fontSize: 10 }}
                  axisLine={{ stroke: "#2E2F36" }}
                  label={{
                    value: "Rework & Defect Risk",
                    angle: -90,
                    position: "insideLeft",
                    offset: -2,
                    style: { textAnchor: "middle", fill: "#AAAAA6", fontSize: 11 },
                  }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0E0F12",
                    borderColor: "rgba(220,220,216,0.16)",
                    borderRadius: "0px",
                    fontSize: "11px",
                    color: "#DCDCD8",
                  }}
                  formatter={(value: number, name: string) => [
                    exposureLabel(value),
                    name === "ungated" ? "Ungated Single Agent" : "AEGIS Gated Pipeline",
                  ]}
                />
                <Bar dataKey="ungated" fill="#686A70" radius={[0, 0, 0, 0]} />
                <Bar dataKey="aegis" fill="#4FA8A8" radius={[0, 0, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <p className="text-xs text-[rgba(220,220,216,0.48)]">
            Early gates intercept flaws before merge rework compounds.
          </p>
        </article>
      </div>
    </div>
  );
}
