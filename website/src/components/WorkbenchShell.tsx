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
    <div className="relative min-h-screen w-full bg-[#121316] text-[#DCDCD8]">
      <SpaceBackdrop />
      <div className="relative z-10">
        <TopNav />
        <PageRulerRail sections={sections} />
        <div className="flex min-h-[calc(100vh-3rem)] flex-col lg:pr-[76px]">
          <main id="main" className="flex-1 bg-transparent">
            {children}
          </main>
          <footer className="wb-bar flex flex-col gap-3 border-t border-[rgba(220,220,216,0.11)] px-6 py-8 md:flex-row md:items-center md:justify-between md:px-14">
            <p className="hud-label text-[rgba(220,220,216,0.58)]">
              © 2026 AEGIS · MIT License · Shipped main branch
            </p>
            <div className="flex flex-wrap items-center gap-5">
              <Link to="/workflows" className="hud-label text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8]">
                Workflows
              </Link>
              <Link to="/catalog" className="hud-label text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8]">
                Catalog
              </Link>
              <Link to="/guide" className="hud-label text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8]">
                Guide
              </Link>
              <a
                href="https://github.com/Saifallah-star/AEGIS"
                target="_blank"
                rel="noopener noreferrer"
                className="hud-label text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8]"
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
    <div className="wb-bar sticky top-12 z-30 border-b border-[rgba(220,220,216,0.11)] bg-[#121316]/95 lg:hidden">
      <div className="flex items-center justify-between gap-4 px-6 py-4 md:px-14 md:py-5">
        <p className="hud-label hidden text-[rgba(220,220,216,0.58)] sm:block">{meta}</p>
        <p className="font-display ml-auto text-right text-2xl font-extrabold tracking-tight text-[#DCDCD8] md:text-4xl">
          <span className="font-mono-code text-lg font-bold text-[#DCDCD8] md:text-2xl">
            {number}
          </span>
          <span
            aria-hidden="true"
            className="mx-2.5 font-mono-code text-lg font-light text-[rgba(220,220,216,0.36)] md:text-2xl"
          >
            /
          </span>
          {title}
        </p>
      </div>
    </div>
  );
}
