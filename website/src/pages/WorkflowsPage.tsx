import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";

export function WorkflowsPage() {
  return (
    <WorkbenchShell sections={[{ id: "lanes", number: "01", label: "Lanes" }]}>
      <section id="lanes">
        <SectionEyebrow number="01" title="Workflows & Lanes" meta="Wave 3 slot" />
        <div className="p-8 text-[#94A3B8]">
          Interactive Adaptive Workflow Lanes explorer (implemented in #18).
        </div>
      </section>
    </WorkbenchShell>
  );
}
