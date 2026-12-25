import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";

export function CatalogPage() {
  return (
    <WorkbenchShell sections={[{ id: "catalog", number: "01", label: "Catalog" }]}>
      <section id="catalog">
        <SectionEyebrow number="01" title="Skills & Agents" meta="Wave 3 slot" />
        <div className="p-8 text-[#94A3B8]">
          Filterable Skills &amp; Subagents catalog (implemented in #17).
        </div>
      </section>
    </WorkbenchShell>
  );
}
