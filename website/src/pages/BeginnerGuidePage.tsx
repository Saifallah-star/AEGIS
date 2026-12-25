import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";

export function BeginnerGuidePage() {
  return (
    <WorkbenchShell sections={[{ id: "guide", number: "01", label: "Guide" }]}>
      <section id="guide">
        <SectionEyebrow number="01" title="Beginner Guide" meta="Wave 3 slot" />
        <div className="p-8 text-[#94A3B8]">
          First 10 Minutes guide and interactive lane picker (implemented in #19).
        </div>
      </section>
    </WorkbenchShell>
  );
}
