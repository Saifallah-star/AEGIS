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
      className="neu-bar sticky top-0 left-0 z-50 w-full border-b border-white/[0.06] backdrop-blur-sm"
    >
      <div className="flex h-12 items-stretch justify-between">
        <div className="flex min-w-0 items-stretch">
          <Link
            to="/"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 border-r border-white/[0.06] px-4 transition-opacity hover:opacity-80 sm:px-5"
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

          <nav aria-label="Main" className="hidden items-center gap-1.5 px-3 lg:flex">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                data-nav-highlight={item.highlight ? "true" : undefined}
                className="group flex items-center whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
              >
                {({ isActive }) => (
                  <span
                    className={`hud-label rounded-xl px-3 py-1.5 transition-all ${
                      item.highlight
                        ? isActive
                          ? "neu-install-btn border border-[#2DD4BF] bg-transparent font-semibold text-[#F2F1EE]"
                          : "neu-install-btn border border-[#2DD4BF]/80 bg-transparent font-semibold text-[#2DD4BF] group-hover:border-[#2DD4BF] group-hover:text-[#F2F1EE]"
                        : isActive
                          ? "neu-inset font-semibold text-[#F2F1EE]"
                          : "border border-transparent text-[#94A3B8] group-hover:border-white/[0.08] group-hover:bg-[#131720] group-hover:text-[#F2F1EE]"
                    }`}
                  >
                    {item.label}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2 pr-2 sm:pr-3">
          <span className="hud-label hidden items-center px-3 text-[#2DD4BF] md:flex">
            V1.4 · MAIN
          </span>
          <a
            href="https://github.com/Saifallah-star/AEGIS"
            target="_blank"
            rel="noopener noreferrer"
            className="hud-label neu-cta hidden items-center rounded-xl px-4 py-1.5 font-semibold hover:opacity-90 sm:flex"
          >
            GitHub
          </a>
          <button
            type="button"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="neu-btn flex items-center justify-center rounded-xl p-1.5 text-[#F2F1EE] lg:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="neu-bar flex flex-col gap-2 border-t border-white/[0.06] px-4 py-3 lg:hidden"
        >
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              data-nav-highlight={item.highlight ? "true" : undefined}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `hud-label flex w-full items-center rounded-xl px-4 py-3 transition-all ${
                  item.highlight
                    ? isActive
                      ? "neu-install-btn border border-[#2DD4BF] bg-transparent font-semibold text-[#F2F1EE]"
                      : "neu-install-btn border border-[#2DD4BF]/80 bg-transparent font-semibold text-[#2DD4BF] hover:border-[#2DD4BF] hover:text-[#F2F1EE]"
                    : isActive
                      ? "neu-inset font-semibold text-[#F2F1EE]"
                      : "neu-btn text-[#94A3B8] hover:text-[#F2F1EE]"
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
            className="hud-label neu-cta flex w-full items-center justify-center rounded-xl px-4 py-3 font-semibold"
          >
            GitHub Repository
          </a>
        </nav>
      )}
    </header>
  );
}
