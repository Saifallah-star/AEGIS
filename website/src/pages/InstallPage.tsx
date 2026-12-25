import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";

export function InstallPage() {
  return (
    <WorkbenchShell sections={[{ id: "install", number: "01", label: "Install" }]}>
      <section id="install">
        <SectionEyebrow number="01" title="Install" meta="Wave 3 slot" />
        <div className="p-8 text-[#94A3B8]">
          Global &amp; Per-Project installation guidance (implemented in #20).
        </div>
      </section>
    </WorkbenchShell>
  );
}
