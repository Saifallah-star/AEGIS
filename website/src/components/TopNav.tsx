import { useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { assetUrl } from "../lib/catalog";

const NAV_ITEMS = [
  { label: "Overview", to: "/", end: true, highlight: false },
  { label: "Workflows", to: "/workflows", end: false, highlight: false },
  { label: "Skills & Agents", to: "/catalog", end: false, highlight: false },
  { label: "Guide", to: "/guide", end: false, highlight: false },
  { label: "Install", to: "/install", end: false, highlight: true },
];

export function TopNav() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header
      id="site-nav"
      className="sticky top-0 left-0 z-50 w-full border-b border-[#3B4656] bg-[#121316]/95 backdrop-blur-sm"
    >
      <div className="flex h-12 items-stretch justify-between">
        <div className="flex min-w-0 items-stretch">
          <Link
            to="/"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 border-r border-[#3B4656] px-4 transition-opacity hover:opacity-80 sm:px-5"
          >
            <img
              src={assetUrl("AEGIS.png")}
              alt="AEGIS Logo"
              className="h-6 w-6 object-contain"
            />
            <span className="hud-label font-semibold tracking-[0.18em] text-[#F2F1EE]">
              AEGIS
            </span>
          </Link>

          <nav aria-label="Main" className="hidden items-stretch lg:flex">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                data-nav-highlight={item.highlight ? "true" : undefined}
                className="group flex h-full items-center px-3 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4A037]"
              >
                {({ isActive }) => (
                  <span
                    className={`hud-label px-2 py-0.5 transition-colors ${
                      item.highlight
                        ? isActive
                          ? "border border-[#2DD4BF] bg-transparent font-semibold text-[#F2F1EE]"
                          : "border border-[#2DD4BF]/75 bg-transparent font-semibold text-[#2DD4BF] group-hover:border-[#2DD4BF] group-hover:text-[#F2F1EE]"
                        : isActive
                          ? "bg-[#F2F1EE] font-semibold text-[#0B0B0C]"
                          : "text-[#94A3B8] group-hover:bg-[#F2F1EE] group-hover:text-[#0B0B0C]"
                    }`}
                  >
                    {item.label}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex items-stretch">
          <span className="hud-label hidden items-center border-l border-[#3B4656] px-4 text-[#1F9D8B] md:flex">
            V1.4 · MAIN
          </span>
          <a
            href="https://github.com/Saifallah-star/AEGIS"
            target="_blank"
            rel="noopener noreferrer"
            className="hud-label hidden items-center bg-[#F2F1EE] px-5 font-semibold text-[#0B0B0C] transition-opacity hover:opacity-85 sm:flex"
          >
            GitHub
          </a>
          <button
            type="button"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="flex items-center justify-center border-l border-[#3B4656] px-4 text-[#F2F1EE] hover:bg-[#1A212B] lg:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-[#3B4656] bg-[#121316] lg:hidden"
        >
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              data-nav-highlight={item.highlight ? "true" : undefined}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `hud-label flex w-full items-center border-b border-[#3B4656]/60 px-5 py-3.5 ${
                  item.highlight
                    ? isActive
                      ? "border border-[#2DD4BF] bg-transparent font-semibold text-[#F2F1EE]"
                      : "border border-[#2DD4BF]/75 bg-transparent font-semibold text-[#2DD4BF] hover:border-[#2DD4BF] hover:text-[#F2F1EE]"
                    : isActive
                      ? "bg-[#F2F1EE] font-semibold text-[#0B0B0C]"
                      : "text-[#94A3B8] hover:bg-[#1A212B] hover:text-[#F2F1EE]"
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
          <a
            href="https://github.com/Saifallah-star/AEGIS"
            target="_blank"
            rel="noopener noreferrer"
            className="hud-label flex w-full items-center bg-[#1A212B] px-5 py-3.5 text-[#D4A037]"
          >
            GitHub Repository
          </a>
        </nav>
      )}
    </header>
  );
}
