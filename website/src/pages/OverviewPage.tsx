import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";
import { FloatingAgentsHero } from "../components/FloatingAgentsHero";
import { PerformanceChartsRow } from "../components/PerformanceChartsRow";
import { WorkflowsContent } from "./WorkflowsPage";
import { CatalogContent } from "./CatalogPage";
import { BeginnerGuideContent } from "./BeginnerGuidePage";
import { InstallContent } from "./InstallPage";
import { useScrollReveal } from "../lib/useScrollReveal";

const OVERVIEW_SECTIONS = [
  { id: "agents", number: "01", label: "Agents" },
  { id: "performance", number: "02", label: "Performance" },
  { id: "workflows", number: "03", label: "Workflows" },
  { id: "catalog", number: "04", label: "Catalog" },
  { id: "guide", number: "05", label: "Guide" },
  { id: "install", number: "06", label: "Install" },
];

function RevealBlock({
  id,
  perf = false,
  children,
}: {
  id: string;
  perf?: boolean;
  children: ReactNode;
}) {
  const { ref, isVisible } = useScrollReveal<HTMLDivElement>();
  return (
    <div
      id={id}
      ref={ref}
      className={`scroll-mt-12 reveal-section ${perf ? "perf-section" : ""} ${isVisible ? "is-visible" : ""}`}
    >
      {children}
    </div>
  );
}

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
      {/* 01 / Agents — clean full-bleed hero with no top bar */}
      <FloatingAgentsHero />

      {/* 02 / Performance */}
      <RevealBlock id="performance">
        <SectionEyebrow
          number="02"
          title="Performance"
          meta="Evidence-labeled metrics & models"
        />
        <section className="bg-transparent">
          <div className="flex flex-col gap-3 border-b border-[#3B4656]/60 bg-[#0D1017]/90 px-6 py-12 md:flex-row md:items-end md:justify-between md:px-14 md:py-16">
            <div>
              <h2 className="font-display text-3xl font-bold text-[#F2F1EE] md:text-4xl">
                Why skills and subagents outperform one giant chat
              </h2>
              <p className="mt-2 max-w-[68ch] text-base leading-relaxed text-[#94A3B8]">
                Every chart carries an Evidence Label distinguishing Measured Repo Metrics
                from Conceptual Models.
              </p>
            </div>
            <Link
              to="/workflows"
              className="hud-label shrink-0 text-[#D4A037] hover:underline"
            >
              Open Workflows Page →
            </Link>
          </div>
          <PerformanceChartsRow />
        </section>
      </RevealBlock>

      {/* 03 / Workflows */}
      <RevealBlock id="workflows" perf>
        <SectionEyebrow
          number="03"
          title="Workflows"
          meta="Fast · Standard · Full AEGIS Lanes"
        />
        <WorkflowsContent embedded />
      </RevealBlock>

      {/* 04 / Catalog */}
      <RevealBlock id="catalog" perf>
        <SectionEyebrow
          number="04"
          title="Catalog"
          meta="Skills · Subagents · Tool boundaries"
        />
        <CatalogContent embedded />
      </RevealBlock>

      {/* 05 / Guide */}
      <RevealBlock id="guide" perf>
        <SectionEyebrow
          number="05"
          title="Guide"
          meta="Mental model · Walkthroughs · Lane picker"
        />
        <BeginnerGuideContent embedded />
      </RevealBlock>

      {/* 06 / Install */}
      <RevealBlock id="install" perf>
        <SectionEyebrow
          number="06"
          title="Install"
          meta="Global or per-project setup"
        />
        <InstallContent embedded />
      </RevealBlock>
    </WorkbenchShell>
  );
}
