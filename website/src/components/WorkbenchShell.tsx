import { Link } from "react-router-dom";
import { TopNav } from "./TopNav";
import { PageRulerRail, type RulerSection } from "./PageRulerRail";
import { SpaceBackdrop } from "./SpaceBackdrop";

interface WorkbenchShellProps {
  sections: RulerSection[];
  children: React.ReactNode;
}

export function WorkbenchShell({ sections, children }: WorkbenchShellProps) {
  return (
    <div className="relative min-h-screen w-full bg-[#0B0D12] text-[#F2F1EE]">
      <SpaceBackdrop />
      <div className="relative z-10">
        <TopNav />
        <PageRulerRail sections={sections} />
        <div className="flex min-h-[calc(100vh-3rem)] flex-col lg:pr-[76px]">
          <main id="main" className="flex-1 bg-transparent">
            {children}
          </main>
          <footer className="neu-bar flex flex-col gap-3 border-t border-white/[0.06] px-6 py-8 md:flex-row md:items-center md:justify-between md:px-14">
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
    <div className="neu-bar sticky top-12 z-30 border-b border-white/[0.06] bg-[#0B0D12]/96 lg:hidden">
      <div className="flex items-center justify-between gap-4 px-6 py-4 md:px-14 md:py-5">
        <p className="hud-label hidden text-[#94A3B8] sm:block">{meta}</p>
        <p className="font-display ml-auto text-right text-2xl font-extrabold tracking-tight text-[#F2F1EE] md:text-4xl">
          <span className="font-mono-code text-lg font-bold text-[#2DD4BF] md:text-2xl">
            {number}
          </span>
          <span
            aria-hidden="true"
            className="mx-2.5 font-mono-code text-lg font-light text-[#475569] md:text-2xl"
          >
            /
          </span>
          {title}
        </p>
      </div>
    </div>
  );
}
