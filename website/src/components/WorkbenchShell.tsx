import { Link } from "react-router-dom";
import { TopNav } from "./TopNav";
import { PageRulerRail, type RulerSection } from "./PageRulerRail";

interface WorkbenchShellProps {
  sections: RulerSection[];
  children: React.ReactNode;
}

export function WorkbenchShell({ sections, children }: WorkbenchShellProps) {
  return (
    <div className="min-h-screen w-full bg-[#121316] text-[#F2F1EE]">
      <TopNav />
      <PageRulerRail sections={sections} />
      <div className="flex min-h-[calc(100vh-3rem)] flex-col lg:pr-[60px]">
        <main id="main" className="flex-1">
          {children}
        </main>
        <footer className="flex flex-col gap-2 border-t border-[#3B4656] bg-[#121316] px-6 py-5 md:flex-row md:items-center md:justify-between md:px-10">
          <p className="hud-label text-[#94A3B8]">
            © 2026 AEGIS · MIT License · Shipped main branch
          </p>
          <div className="flex flex-wrap items-center gap-5">
            <Link to="/workflows" className="hud-label text-[#94A3B8] hover:text-[#F2F1EE]">
              Workflows
            </Link>
            <Link to="/catalog" className="hud-label text-[#94A3B8] hover:text-[#F2F1EE]">
              Catalog
            </Link>
            <Link to="/guide" className="hud-label text-[#94A3B8] hover:text-[#F2F1EE]">
              Guide
            </Link>
            <a
              href="https://github.com/Saifallah-star/AEGIS"
              target="_blank"
              rel="noopener noreferrer"
              className="hud-label text-[#94A3B8] hover:text-[#F2F1EE]"
            >
              GitHub
            </a>
          </div>
        </footer>
      </div>
    </div>
  );
}

interface SectionEyebrowProps {
  number: string;
  title: string;
  meta: string;
}

export function SectionEyebrow({ number, title, meta }: SectionEyebrowProps) {
  return (
    <div className="sticky top-12 z-30 border-y border-[#3B4656] bg-[#121316]/80 backdrop-blur-md">
      <div className="flex items-center justify-between gap-4 px-6 py-3 md:px-10">
        <p className="hud-label text-[#F2F1EE]">
          <span className="text-[#94A3B8]">{number}</span>
          <span aria-hidden="true" className="mx-2 text-[#3B4656]">
            /
          </span>
          {title}
        </p>
        <p className="hud-label hidden text-[#94A3B8] sm:block">{meta}</p>
      </div>
    </div>
  );
}
