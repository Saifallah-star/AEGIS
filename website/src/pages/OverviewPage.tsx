import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";
import { FloatingAgentsHero } from "../components/FloatingAgentsHero";
import { PerformanceChartsRow } from "../components/PerformanceChartsRow";
import { catalog, lanes } from "../lib/catalog";

const OVERVIEW_SECTIONS = [
  { id: "agents", number: "01", label: "Agents" },
  { id: "performance", number: "02", label: "Performance" },
  { id: "explore", number: "03", label: "Explore" },
];

export function OverviewPage() {
  const { hash } = useLocation();

  useEffect(() => {
    if (!hash) return;
    const id = hash.replace(/^#/, "");
    const el = document.getElementById(id);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [hash]);

  return (
    <WorkbenchShell sections={OVERVIEW_SECTIONS}>
      <SectionEyebrow
        number="01"
        title="Agents"
        meta="Hover to inspect · Click any mascot"
      />
      <FloatingAgentsHero />

      <div id="performance">
        <SectionEyebrow
          number="02"
          title="Performance"
          meta="Evidence-labeled metrics & models"
        />
        <section className="bg-[#121316]">
          <div className="flex flex-col gap-2 px-6 py-6 md:flex-row md:items-end md:justify-between md:px-10">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#F2F1EE]">
                Why skills and subagents outperform one giant chat
              </h2>
              <p className="mt-1 text-sm text-[#94A3B8]">
                Every chart carries an Evidence Label distinguishing Measured Repo Metrics
                from Conceptual Models.
              </p>
            </div>
            <Link
              to="/workflows"
              className="hud-label shrink-0 text-[#D4A037] hover:underline"
            >
              Explore Workflows &amp; Lanes
            </Link>
          </div>
          <PerformanceChartsRow />
        </section>
      </div>

      <div id="explore">
        <SectionEyebrow
          number="03"
          title="Explore"
          meta="Lanes · Catalog · Guide"
        />
        <section className="grid w-full grid-cols-1 gap-px bg-[#3B4656] md:grid-cols-3">
          <Link
            to="/workflows"
            className="flex flex-col gap-2 bg-[#1A212B] p-6 transition-colors hover:bg-[#2B3440]"
          >
            <h3 className="font-display text-lg font-bold text-[#F2F1EE]">
              {lanes.length} Adaptive Workflow Lanes
            </h3>
            <p className="text-sm text-[#94A3B8]">
              Pick Fast Lane, Standard Lane, or Full AEGIS Lane with clickable stages and
              Goldfish Gate details.
            </p>
            <span className="hud-label mt-auto pt-2 text-[#D4A037]">Open Workflows</span>
          </Link>

          <Link
            to="/catalog"
            className="flex flex-col gap-2 bg-[#1A212B] p-6 transition-colors hover:bg-[#2B3440]"
          >
            <h3 className="font-display text-lg font-bold text-[#F2F1EE]">
              {catalog.totals.skillCount} Skills &amp; {catalog.totals.subagentCount}{" "}
              Subagents
            </h3>
            <p className="text-sm text-[#94A3B8]">
              Search skills, filter by category or subagent, copy slash commands, and
              audit least-privilege tool boundaries.
            </p>
            <span className="hud-label mt-auto pt-2 text-[#D4A037]">Browse Catalog</span>
          </Link>

          <Link
            to="/guide"
            className="flex flex-col gap-2 bg-[#1A212B] p-6 transition-colors hover:bg-[#2B3440]"
          >
            <h3 className="font-display text-lg font-bold text-[#F2F1EE]">
              First 10 Minutes Guide
            </h3>
            <p className="text-sm text-[#94A3B8]">
              Never used a Skill? Walk through two real sessions and generate your starter
              prompt.
            </p>
            <span className="hud-label mt-auto pt-2 text-[#D4A037]">Start Guide</span>
          </Link>
        </section>
      </div>
    </WorkbenchShell>
  );
}
