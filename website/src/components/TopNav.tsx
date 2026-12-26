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
      className="wb-bar sticky top-0 left-0 z-50 w-full border-b border-[rgba(220,220,216,0.11)] backdrop-blur-sm"
    >
      <div className="flex h-12 items-stretch justify-between">
        <div className="flex min-w-0 items-stretch">
          <Link
            to="/"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 border-r border-[rgba(220,220,216,0.11)] px-4 transition-opacity hover:opacity-80 sm:px-5"
          >
            <img
              src={assetUrl("AEGIS.png")}
              alt="AEGIS Logo"
              className="h-6 w-6 object-contain"
            />
            <span className="hud-label font-semibold tracking-[0.18em] text-[#DCDCD8]">
              AEGIS
            </span>
          </Link>

          <nav aria-label="Main" className="hidden items-stretch gap-1 px-3 lg:flex">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                data-nav-highlight={item.highlight ? "true" : undefined}
                className="group flex items-stretch whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
              >
                {({ isActive }) =>
                  item.highlight ? (
                    <span className="flex items-center px-1.5">
                      <span
                        className={`hud-label rounded-none bg-[#DCDCD8] px-4 py-1.5 font-semibold text-[#121316] transition-colors group-hover:bg-[#CECEC9] ${
                          isActive ? "border-b-2 border-[#4FA8A8]" : ""
                        }`}
                      >
                        {item.label}
                      </span>
                    </span>
                  ) : (
                    <span
                      className={`hud-label flex items-center border-b-2 px-3.5 transition-colors ${
                        isActive
                          ? "border-[#4FA8A8] font-semibold text-[#DCDCD8]"
                          : "border-transparent text-[rgba(220,220,216,0.58)] group-hover:text-[#DCDCD8]"
                      }`}
                    >
                      {item.label}
                    </span>
                  )
                }
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2 pr-2 sm:pr-3">
          <span className="hud-label hidden items-center px-3 text-[rgba(220,220,216,0.58)] md:flex">
            V1.4 · MAIN
          </span>
          <a
            href="https://github.com/Saifallah-star/AEGIS"
            target="_blank"
            rel="noopener noreferrer"
            className="hud-label hidden items-center rounded-none border border-[rgba(220,220,216,0.22)] bg-transparent px-4 py-1.5 font-semibold text-[#DCDCD8] transition-colors hover:border-[rgba(220,220,216,0.38)] hover:bg-[rgba(220,220,216,0.06)] sm:flex"
          >
            GitHub
          </a>
          <button
            type="button"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="wb-btn flex items-center justify-center rounded-none p-1.5 text-[#DCDCD8] lg:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="wb-bar flex flex-col gap-1.5 border-t border-[rgba(220,220,216,0.11)] px-4 py-3 lg:hidden"
        >
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              data-nav-highlight={item.highlight ? "true" : undefined}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                item.highlight
                  ? `hud-label flex w-full items-center justify-center rounded-none bg-[#DCDCD8] px-4 py-3 font-semibold text-[#121316] transition-colors hover:bg-[#CECEC9] ${
                      isActive ? "border-b-2 border-[#4FA8A8]" : ""
                    }`
                  : `hud-label flex w-full items-center border-b-2 px-4 py-3 transition-colors ${
                      isActive
                        ? "border-[#4FA8A8] font-semibold text-[#DCDCD8]"
                        : "border-transparent text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8]"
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
            className="hud-label mt-1 flex w-full items-center justify-center rounded-none border border-[rgba(220,220,216,0.22)] bg-transparent px-4 py-3 font-semibold text-[#DCDCD8] transition-colors hover:border-[rgba(220,220,216,0.38)] hover:bg-[rgba(220,220,216,0.06)]"
          >
            GitHub Repository
          </a>
        </nav>
      )}
    </header>
  );
}
