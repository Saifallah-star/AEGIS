import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowUpRight, Check, Copy, Minus, RotateCcw, Search, X } from "lucide-react";
import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";
import {
  assetUrl,
  catalog,
  type SkillEntry,
  type SubagentEntry,
} from "../lib/catalog";
import { useClipboard } from "../lib/useClipboard";

type CatalogTab = "skills" | "agents";

const CANONICAL_CATEGORY_ORDER = [
  "Intake & Routing",
  "Design & Specs",
  "Build & Debug",
  "Review & Quality",
  "Meta & Docs",
  "General",
];

const CANONICAL_TOOL_ORDER = [
  "read_file",
  "search_web",
  "run_command",
  "write_file",
  "edit_file",
  "invoke_subagent",
];

const TAB_ORDER: CatalogTab[] = ["skills", "agents"];

function slugifyCategory(category: string): string {
  return category
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function getOrderedCategories(skills: SkillEntry[]): string[] {
  const present = new Set(skills.map((s) => s.category));
  const canonical = CANONICAL_CATEGORY_ORDER.filter((cat) => present.has(cat));
  const extras = Array.from(present)
    .filter((cat) => !CANONICAL_CATEGORY_ORDER.includes(cat))
    .sort((a, b) => a.localeCompare(b));
  return [...canonical, ...extras];
}

function getOrderedTools(subagents: SubagentEntry[]): string[] {
  const present = new Set(subagents.flatMap((a) => a.tools));
  const canonical = CANONICAL_TOOL_ORDER.filter((tool) => present.has(tool));
  const extras = Array.from(present)
    .filter((tool) => !CANONICAL_TOOL_ORDER.includes(tool))
    .sort((a, b) => a.localeCompare(b));
  return [...canonical, ...extras];
}

function getPermissionBadge(agent: SubagentEntry): {
  label: string;
  className: string;
} {
  if (agent.reportOnlyWriter) {
    return {
      label: "Write-capable · Report-only",
      className: "wb-pill rounded-none text-[rgba(220,220,216,0.68)]",
    };
  }
  if (agent.permissionTier === "read-only") {
    return {
      label: "Read-only",
      className: "rounded-none border border-[rgba(220,220,216,0.2)] bg-[rgba(220,220,216,0.08)] text-[#DCDCD8]",
    };
  }
  return {
    label: "Write-capable",
    className: "wb-pill rounded-none text-[rgba(220,220,216,0.68)]",
  };
}

function resolveInitialTab(tabParam: string | null, hashId: string): CatalogTab {
  if (tabParam === "agents") return "agents";
  if (tabParam === "skills") return "skills";
  if (
    hashId &&
    catalog.subagents.some((a) => a.id === hashId) &&
    !catalog.skills.some((s) => s.id === hashId)
  ) {
    return "agents";
  }
  return "skills";
}

function decodeHashId(hash: string): string {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function matchesCategoryParam(category: string, param: string): boolean {
  if (!param) return true;
  const normalized = param.trim().toLowerCase();
  return (
    slugifyCategory(category) === normalized || category.toLowerCase() === normalized
  );
}

interface SkillCardProps {
  skill: SkillEntry;
  highlighted: boolean;
  isCopied: boolean;
  isFallback: boolean;
  idPrefix?: string;
  onCopy: (skill: SkillEntry, commandEl: HTMLElement | null) => void;
}

function SkillCard({
  skill,
  highlighted,
  isCopied,
  isFallback,
  idPrefix = "",
  onCopy,
}: SkillCardProps) {
  const commandRef = useRef<HTMLSpanElement | null>(null);

  return (
    <article
      id={`${idPrefix}${skill.id}`}
      data-highlighted={highlighted ? "true" : undefined}
      className={`tactile-card flex flex-col justify-between gap-4 rounded-none p-5 transition-colors scroll-mt-28 md:p-6 ${
        highlighted
          ? "active-top-cyan border-0 border-t-[3px] border-t-[#4FA8A8]"
          : "bg-[#16171B] hover:bg-[#1C1D22]"
      }`}
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-medium tracking-[-0.015em] text-[#DCDCD8] break-words">
              {skill.name}
            </h3>
            <p className="hud-label mt-1 text-[9px] text-[rgba(220,220,216,0.48)]">{skill.category}</p>
          </div>
          <span className="font-mono-code wb-pill shrink-0 rounded-none px-2 py-0.5 text-[11px] font-medium text-[rgba(220,220,216,0.72)]">
            ~{skill.indexTokens} tok
          </span>
        </div>

        <p className="text-sm leading-relaxed text-[rgba(220,220,216,0.58)]">{skill.description}</p>
      </div>

      <div className="flex flex-col gap-3 border-t border-[rgba(220,220,216,0.11)] pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {skill.subagents.length > 0 ? (
            skill.subagents.map((ownerId) => (
              <Link
                key={ownerId}
                to={`/agents/${ownerId}`}
                className="hud-label wb-pill rounded-none px-2 py-1 text-[9px] text-[#DCDCD8] transition-colors hover:border-[rgba(220,220,216,0.24)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
              >
                {ownerId}
              </Link>
            ))
          ) : (
            <span className="hud-label wb-pill rounded-none px-2 py-1 text-[9px] text-[rgba(220,220,216,0.58)]">
              Direct / Orchestrator
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            ref={commandRef}
            className="font-mono-code text-xs font-semibold text-[#DCDCD8]"
          >
            {skill.command}
          </span>
          <button
            type="button"
            onClick={() => onCopy(skill, commandRef.current)}
            aria-label={`Copy ${skill.command}`}
            className="hud-label wb-btn inline-flex items-center gap-1.5 rounded-none px-3 py-1.5 text-[9px] text-[#DCDCD8] hover:border-[rgba(220,220,216,0.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
          >
            {isCopied ? (
              <>
                <Check className="h-3 w-3 text-[#DCDCD8]" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                {isFallback ? "Ctrl/Cmd+C" : "Copy"}
              </>
            )}
          </button>
        </div>

        {isFallback && (
          <p role="status" className="font-mono-code text-[11px] text-[rgba(220,220,216,0.68)]">
            Press Ctrl/Cmd+C to copy
          </p>
        )}
      </div>
    </article>
  );
}

interface SubagentCardProps {
  agent: SubagentEntry;
  highlighted: boolean;
  idPrefix?: string;
}

function SubagentCard({ agent, highlighted, idPrefix = "" }: SubagentCardProps) {
  const badge = getPermissionBadge(agent);
  const hasSandboxedRun =
    agent.permissionTier === "read-only" && agent.tools.includes("run_command");

  return (
    <article
      id={`${idPrefix}${agent.id}`}
      data-highlighted={highlighted ? "true" : undefined}
      className={`tactile-card flex flex-col gap-5 rounded-none p-6 transition-colors scroll-mt-28 md:p-7 ${
        highlighted
          ? "active-top-cyan border-0 border-t-[3px] border-t-[#4FA8A8]"
          : "bg-[#16171B] hover:bg-[#1C1D22]"
      }`}
    >
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <Link
          to={`/agents/${agent.id}`}
          aria-label={`Inspect ${agent.name} subagent`}
          className="flex h-28 w-28 shrink-0 items-center justify-center transition-transform hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
        >
          <img
            src={assetUrl(agent.mascotAsset)}
            alt={`${agent.name} mascot`}
            loading="lazy"
            decoding="async"
            className="h-28 w-28 object-contain"
          />
        </Link>

        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-display text-2xl font-medium tracking-[-0.02em] text-[#DCDCD8]">
              <Link
                to={`/agents/${agent.id}`}
                className="transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
              >
                {agent.name}
              </Link>
            </h3>
            <span className={`hud-label px-2.5 py-0.5 text-[9px] ${badge.className}`}>
              {badge.label}
            </span>
          </div>

          <p className="text-sm leading-relaxed text-[rgba(220,220,216,0.58)]">{agent.roleSummary}</p>

          {hasSandboxedRun && (
            <p className="font-mono-code text-[11px] text-[rgba(220,220,216,0.68)]">
              Includes sandboxed run_command (no file-edit tools)
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-[rgba(220,220,216,0.11)] pt-4">
        <p className="hud-label text-[9px] text-[rgba(220,220,216,0.48)]">
          Declared tools ({agent.tools.length})
        </p>
        <div className="flex flex-wrap gap-1.5">
          {agent.tools.map((tool) => (
            <span
              key={tool}
              className="font-mono-code wb-well rounded-none px-2.5 py-1 text-[11px] text-[#DCDCD8]"
            >
              {tool}
            </span>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-[rgba(220,220,216,0.11)] pt-4">
        <div className="flex items-center justify-between gap-2">
          <p className="hud-label text-[9px] text-[rgba(220,220,216,0.48)]">
            Bound skills ({agent.boundSkills.length})
          </p>
          <Link
            to={`/agents/${agent.id}`}
            className="group hud-label inline-flex items-center gap-1 text-[9px] text-[#DCDCD8] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
          >
            Profile
            <ArrowUpRight className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
          </Link>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {agent.boundSkills.map((skillId) => (
            <Link
              key={skillId}
              to={`/catalog?tab=skills#${skillId}`}
              className="font-mono-code wb-btn rounded-none px-2.5 py-1 text-[11px] text-[rgba(220,220,216,0.78)] hover:text-[#DCDCD8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
            >
              /{skillId}
            </Link>
          ))}
        </div>
      </div>
    </article>
  );
}

interface PermissionMatrixProps {
  subagents: SubagentEntry[];
  tools: string[];
}

function PermissionMatrix({ subagents, tools }: PermissionMatrixProps) {
  return (
    <div className="px-6 pb-10 md:px-14">
      <div className="wb-surface overflow-x-auto rounded-none">
      <table
        aria-label="Tool permission matrix"
        className="w-full min-w-[720px] border-collapse text-left"
      >
        <thead>
          <tr className="border-b border-[rgba(220,220,216,0.11)] bg-[#0E0F12]">
            <th scope="col" className="hud-label px-5 py-3.5 text-[#DCDCD8]">
              Subagent
            </th>
            <th scope="col" className="hud-label px-4 py-3.5 text-[rgba(220,220,216,0.58)]">
              Permission
            </th>
            {tools.map((tool) => (
              <th
                key={tool}
                scope="col"
                className="font-mono-code px-3 py-3.5 text-center text-[11px] font-medium text-[rgba(220,220,216,0.58)]"
              >
                {tool}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {subagents.map((agent) => {
            const badge = getPermissionBadge(agent);
            return (
              <tr
                key={agent.id}
                className="border-b border-[rgba(220,220,216,0.11)] transition-colors last:border-b-0 hover:bg-[rgba(220,220,216,0.03)]"
              >
                <th scope="row" className="px-5 py-3 font-medium whitespace-nowrap">
                  <Link
                    to={`/agents/${agent.id}`}
                    className="font-display text-sm font-bold text-[#DCDCD8] transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
                  >
                    {agent.name}
                  </Link>
                </th>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span
                    className={`hud-label inline-block px-2.5 py-0.5 text-[9px] ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </td>
                {tools.map((tool) => {
                  const allowed = agent.tools.includes(tool);
                  const isMutating = tool === "write_file" || tool === "edit_file";
                  return (
                    <td key={tool} className="px-3 py-3 text-center">
                      {allowed ? (
                        <span
                          className={`inline-flex items-center justify-center ${
                            isMutating ? "text-[rgba(220,220,216,0.62)]" : "text-[#DCDCD8]"
                          }`}
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          <span className="sr-only">Allowed</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center text-[rgba(220,220,216,0.2)]">
                          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="sr-only">Not declared</span>
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

export function CatalogContent({ embedded = false }: { embedded?: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const { copiedKey, fallbackKey, copy } = useClipboard(2000);
  const tabRefs = useRef<Record<CatalogTab, HTMLButtonElement | null>>({
    skills: null,
    agents: null,
  });

  const [localState, setLocalState] = useState({
    tab: "skills" as CatalogTab,
    category: "",
    subagent: "",
    q: "",
  });

  const hashId = embedded ? "" : decodeHashId(location.hash);
  const activeTab: CatalogTab = embedded
    ? localState.tab
    : resolveInitialTab(searchParams.get("tab"), hashId);
  const categoryParam = embedded ? localState.category : (searchParams.get("category") ?? "");
  const subagentParam = embedded ? localState.subagent : (searchParams.get("subagent") ?? "");
  const queryParam = embedded ? localState.q : (searchParams.get("q") ?? "");

  const categories = useMemo(() => getOrderedCategories(catalog.skills), []);
  const allTools = useMemo(() => getOrderedTools(catalog.subagents), []);

  const filteredSkills = useMemo(() => {
    const keyword = queryParam.trim().toLowerCase();
    return catalog.skills.filter((skill) => {
      if (!matchesCategoryParam(skill.category, categoryParam)) {
        return false;
      }
      if (subagentParam === "direct") {
        if (skill.subagents.length > 0) return false;
      } else if (subagentParam) {
        if (!skill.subagents.includes(subagentParam)) return false;
      }
      if (keyword) {
        const haystack = [
          skill.id,
          skill.name,
          skill.command,
          skill.description,
          skill.category,
          ...skill.subagents,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(keyword)) return false;
      }
      return true;
    });
  }, [categoryParam, queryParam, subagentParam]);

  useEffect(() => {
    if (embedded || !hashId) return;
    const target = document.getElementById(hashId);
    if (!target || typeof target.scrollIntoView !== "function") return;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "center",
    });
  }, [activeTab, embedded, hashId]);

  const updateParams = (updates: Record<string, string | null>) => {
    if (embedded) {
      setLocalState((prev) => ({
        ...prev,
        ...(updates.tab !== undefined ? { tab: (updates.tab as CatalogTab) || "skills" } : {}),
        ...(updates.category !== undefined ? { category: updates.category ?? "" } : {}),
        ...(updates.subagent !== undefined ? { subagent: updates.subagent ?? "" } : {}),
        ...(updates.q !== undefined ? { q: updates.q ?? "" } : {}),
      }));
      return;
    }
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (!value) {
        next.delete(key);
      } else {
        next.set(key, value);
      }
    }
    setSearchParams(next, { replace: true });
  };

  const handleSelectTab = (tab: CatalogTab) => {
    updateParams({ tab });
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const currentIndex = TAB_ORDER.indexOf(activeTab);
    let nextTab: CatalogTab | null = null;
    if (event.key === "ArrowRight") {
      nextTab = TAB_ORDER[(currentIndex + 1) % TAB_ORDER.length];
    } else if (event.key === "ArrowLeft") {
      nextTab = TAB_ORDER[(currentIndex - 1 + TAB_ORDER.length) % TAB_ORDER.length];
    } else if (event.key === "Home") {
      nextTab = TAB_ORDER[0];
    } else if (event.key === "End") {
      nextTab = TAB_ORDER[TAB_ORDER.length - 1];
    }
    if (nextTab) {
      event.preventDefault();
      handleSelectTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };

  const handleResetFilters = () => {
    if (embedded) {
      setLocalState((prev) => ({ ...prev, category: "", subagent: "", q: "" }));
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete("category");
    next.delete("subagent");
    next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const hasActiveFilters = Boolean(categoryParam || subagentParam || queryParam.trim());
  const p = embedded ? "home-cat-" : "";
  const HeadingTag = embedded ? "h2" : "h1";

  return (
    <>
      <section id={embedded ? "home-catalog-header" : "catalog-header"}>
        {!embedded && (
          <SectionEyebrow
            number="01"
            title="Skills & Agents"
            meta={`${catalog.totals.skillCount} skills · ${catalog.totals.subagentCount} subagents · ~${catalog.totals.indexTokenTotal} index tok`}
          />
        )}

        <div className="bg-transparent px-6 py-12 md:px-14 md:py-16">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-[720px]">
              <p className="hud-label mb-3 hidden text-[10px] text-[rgba(220,220,216,0.42)] lg:block">
                {embedded ? "04 / Catalog" : "01 / Skills & Agents"}
              </p>
              <HeadingTag className="font-display text-4xl font-medium leading-[1.02] tracking-[-0.035em] text-[#DCDCD8] sm:text-5xl md:text-6xl">
                Skills &amp; Subagents <span className="font-serif-accent">Catalog</span>
              </HeadingTag>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-[rgba(220,220,216,0.58)] md:text-lg">
                Browse every build-time synced slash command, Progressive Disclosure Index
                token weight, and Subagent tool permission boundary on the shipped{" "}
                <span className="font-mono-code text-[#DCDCD8]">main</span> branch.
              </p>
              {embedded && (
                <Link
                  to="/catalog"
                  className="hud-label mt-4 inline-block text-[#DCDCD8] hover:underline"
                >
                  Open full catalog →
                </Link>
              )}
            </div>

            <div className="grid grid-cols-3 gap-px border border-[rgba(220,220,216,0.11)] bg-[rgba(220,220,216,0.11)] sm:w-auto">
              <div className="bg-[#16171B] px-5 py-3.5">
                <p className="font-mono-code text-lg font-medium text-[#DCDCD8]">
                  {catalog.totals.skillCount}
                </p>
                <p className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">Skills</p>
              </div>
              <div className="bg-[#16171B] px-5 py-3.5">
                <p className="font-mono-code text-lg font-medium text-[#DCDCD8]">
                  {catalog.totals.subagentCount}
                </p>
                <p className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">Subagents</p>
              </div>
              <div className="bg-[#16171B] px-5 py-3.5">
                <p className="font-mono-code text-lg font-medium text-[#DCDCD8]">
                  ~{catalog.totals.indexTokenTotal}
                </p>
                <p className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">Index tok</p>
              </div>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Catalog views"
            className="wb-well mt-8 inline-flex gap-1.5 rounded-none p-1.5"
          >
            <button
              ref={(el) => {
                tabRefs.current.skills = el;
              }}
              id={`${p}tab-skills`}
              role="tab"
              type="button"
              aria-selected={activeTab === "skills"}
              aria-controls={`${p}panel-skills`}
              tabIndex={activeTab === "skills" ? 0 : -1}
              onClick={() => handleSelectTab("skills")}
              onKeyDown={handleTabKeyDown}
              className={`hud-label rounded-none px-6 py-2.5 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8] ${
                activeTab === "skills"
                  ? "active-top-cyan text-[#DCDCD8]"
                  : "text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8]"
              }`}
            >
              Skills ({catalog.totals.skillCount})
            </button>
            <button
              ref={(el) => {
                tabRefs.current.agents = el;
              }}
              id={`${p}tab-agents`}
              role="tab"
              type="button"
              aria-selected={activeTab === "agents"}
              aria-controls={`${p}panel-agents`}
              tabIndex={activeTab === "agents" ? 0 : -1}
              onClick={() => handleSelectTab("agents")}
              onKeyDown={handleTabKeyDown}
              className={`hud-label rounded-none px-6 py-2.5 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8] ${
                activeTab === "agents"
                  ? "active-top-cyan text-[#DCDCD8]"
                  : "text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8]"
              }`}
            >
              Subagents ({catalog.totals.subagentCount})
            </button>
          </div>
        </div>
      </section>

      {activeTab === "skills" ? (
        <section
          id={`${p}panel-skills`}
          role="tabpanel"
          aria-labelledby={`${p}tab-skills`}
          tabIndex={0}
          className="focus:outline-none"
        >
          <div id={embedded ? "home-skills-grid" : "skills-grid"}>
            {!embedded && (
              <SectionEyebrow
                number="02"
                title="Skills"
                meta={`Showing ${filteredSkills.length} of ${catalog.totals.skillCount}`}
              />
            )}

            <div className="flex flex-col gap-5 px-6 py-8 md:px-14">
              <div className="wb-surface flex flex-col gap-5 rounded-none p-5 md:p-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_240px]">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${p}catalog-search`} className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">
                    Search skills
                  </label>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[rgba(220,220,216,0.48)]"
                      aria-hidden="true"
                    />
                    <input
                      id={`${p}catalog-search`}
                      type="search"
                      value={queryParam}
                      onChange={(e) => updateParams({ q: e.target.value || null })}
                      placeholder="Filter by name, /command, or description..."
                      className="wb-well w-full rounded-none py-2.5 pl-9 pr-9 text-sm text-[#DCDCD8] placeholder:text-[rgba(220,220,216,0.36)] focus-visible:border-[rgba(220,220,216,0.28)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#4FA8A8]"
                    />
                    {queryParam && (
                      <button
                        type="button"
                        onClick={() => updateParams({ q: null })}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8] focus-visible:outline-2 focus-visible:outline-[#4FA8A8]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${p}subagent-filter`} className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">
                    Subagent
                  </label>
                  <select
                    id={`${p}subagent-filter`}
                    value={subagentParam}
                    onChange={(e) => updateParams({ subagent: e.target.value || null })}
                    className="wb-well w-full rounded-none px-3 py-2.5 text-sm text-[#DCDCD8] focus-visible:border-[rgba(220,220,216,0.28)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#4FA8A8]"
                  >
                    <option value="">All subagents</option>
                    <option value="direct">Direct / Orchestrator</option>
                    {catalog.subagents.map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div
                  role="group"
                  aria-label="Filter by category"
                  className="flex flex-wrap gap-2"
                >
                  <button
                    type="button"
                    aria-pressed={!categoryParam}
                    onClick={() => updateParams({ category: null })}
                    className={`hud-label rounded-none px-3.5 py-2 text-[9px] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8] ${
                      !categoryParam
                        ? "active-top-cyan text-[#DCDCD8]"
                        : "wb-btn text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8]"
                    }`}
                  >
                    All
                  </button>
                  {categories.map((cat) => {
                    const slug = slugifyCategory(cat);
                    const isActive = Boolean(categoryParam) && matchesCategoryParam(cat, categoryParam);
                    return (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => updateParams({ category: slug })}
                        className={`hud-label rounded-none px-3.5 py-2 text-[9px] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8] ${
                          isActive
                            ? "active-top-cyan text-[#DCDCD8]"
                            : "wb-btn text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8]"
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-4">
                  <p aria-live="polite" className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">
                    Showing {filteredSkills.length} of {catalog.totals.skillCount} skills
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="hud-label inline-flex items-center gap-1.5 text-[9px] text-[#DCDCD8] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Reset
                    </button>
                  )}
                </div>
              </div>
            </div>
            </div>

            {filteredSkills.length > 0 ? (
              <div className="px-6 pb-10 md:px-14">
                <div className="grid w-full grid-cols-1 gap-px border border-[rgba(220,220,216,0.11)] bg-[rgba(220,220,216,0.11)] md:grid-cols-2 xl:grid-cols-3">
                  {filteredSkills.map((skill) => (
                    <SkillCard
                      key={skill.id}
                      skill={skill}
                      idPrefix={p}
                      highlighted={hashId === skill.id}
                      isCopied={copiedKey === skill.id}
                      isFallback={fallbackKey === skill.id}
                      onCopy={(entry, el) => {
                        void copy(entry.command, entry.id, el);
                      }}
                    />
                  ))}
                  {!hasActiveFilters && (
                    <div className="flex flex-col justify-between gap-6 rounded-none bg-[#121316] p-6 md:col-span-2 md:flex-row md:items-end md:p-7 xl:col-span-1 xl:flex-col xl:items-start">
                      <div>
                        <p className="hud-label text-[9px] text-[rgba(220,220,216,0.42)]">
                          Extensible
                        </p>
                        <h3 className="mt-3 font-display text-2xl font-medium leading-[1.08] tracking-[-0.03em] text-[#DCDCD8] sm:text-3xl">
                          A skill for <span className="text-[#4FA8A8]">every problem</span>.
                        </h3>
                        <p className="mt-3 max-w-xl text-sm leading-relaxed text-[rgba(220,220,216,0.58)]">
                          Drop a <code className="font-mono-code text-[#DCDCD8]">SKILL.md</code> into{" "}
                          <code className="font-mono-code text-[#DCDCD8]">.agents/skills/</code> to teach AEGIS your
                          team&apos;s workflows, standards, or runbooks.
                        </p>
                      </div>
                      <a
                        href="https://github.com/Saifallah-star/AEGIS/blob/main/CONTRIBUTING.md"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group hud-label wb-cta inline-flex w-fit shrink-0 items-center gap-2 rounded-none px-4 py-2.5 text-[10px] font-semibold hover:opacity-95"
                      >
                        Author a Skill
                        <ArrowUpRight
                          className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                          aria-hidden="true"
                        />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="wb-well mx-6 flex flex-col items-center justify-center gap-4 rounded-none px-6 py-16 text-center md:mx-14">
                <p className="font-display text-lg font-medium text-[#DCDCD8]">
                  No skills match your active filters
                </p>
                <p className="max-w-[440px] text-sm text-[rgba(220,220,216,0.58)]">
                  Try broadening your keyword search, switching category chips, or resetting
                  all filters to inspect all {catalog.totals.skillCount} skills.
                </p>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="hud-label wb-btn inline-flex items-center gap-2 rounded-none px-4 py-2 text-[10px] text-[#DCDCD8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4FA8A8]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Reset Filters
                </button>
              </div>
            )}
          </div>
        </section>
      ) : (
        <section
          id={`${p}panel-agents`}
          role="tabpanel"
          aria-labelledby={`${p}tab-agents`}
          tabIndex={0}
          className="focus:outline-none"
        >
          <div id={embedded ? "home-agents-grid" : "agents-grid"}>
            {!embedded && (
              <SectionEyebrow
                number="02"
                title="Subagents"
                meta="Least-privilege tool boundaries"
              />
            )}
            <div className="px-6 py-8 md:px-14">
              <div className="grid w-full grid-cols-1 gap-px border border-[rgba(220,220,216,0.11)] bg-[rgba(220,220,216,0.11)] lg:grid-cols-2">
                {catalog.subagents.map((agent) => (
                  <SubagentCard
                    key={agent.id}
                    agent={agent}
                    idPrefix={p}
                    highlighted={hashId === agent.id}
                  />
                ))}
              </div>
            </div>
          </div>

          <div id={embedded ? "home-permission-matrix" : "permission-matrix"}>
            {!embedded && (
              <SectionEyebrow
                number="03"
                title="Tool Permission Matrix"
                meta={`${catalog.subagents.length} subagents · ${allTools.length} declared tools`}
              />
            )}
            <PermissionMatrix subagents={catalog.subagents} tools={allTools} />
          </div>
        </section>
      )}
    </>
  );
}

export function CatalogPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const hashId = decodeHashId(location.hash);
  const activeTab = resolveInitialTab(searchParams.get("tab"), hashId);

  const sections =
    activeTab === "skills"
      ? [
          { id: "catalog-header", number: "01", label: "Catalog" },
          { id: "skills-grid", number: "02", label: "Skills" },
        ]
      : [
          { id: "catalog-header", number: "01", label: "Catalog" },
          { id: "agents-grid", number: "02", label: "Subagents" },
          { id: "permission-matrix", number: "03", label: "Matrix" },
        ];

  return (
    <WorkbenchShell sections={sections}>
      <CatalogContent />
    </WorkbenchShell>
  );
}
