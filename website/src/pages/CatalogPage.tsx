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
      className: "border-[#D4A037] bg-[#3B2E12] text-[#D4A037]",
    };
  }
  if (agent.permissionTier === "read-only") {
    return {
      label: "Read-only",
      className: "border-[#1F9D8B] bg-[#133834] text-[#1F9D8B]",
    };
  }
  return {
    label: "Write-capable",
    className: "border-[#D4A037] bg-[#3B2E12] text-[#D4A037]",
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
      className={`tactile-card flex flex-col justify-between gap-4 rounded-xl border p-5 transition-colors scroll-mt-28 md:p-6 ${
        highlighted
          ? "border-[#D4A037] bg-[#161C27]/95 ring-1 ring-[#D4A037]/50"
          : "border-[#2A3446] bg-[#11151E]/90 hover:border-[#475569] hover:bg-[#171E2B]/95"
      }`}
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-[#F2F1EE] break-words">
              {skill.name}
            </h3>
            <p className="hud-label mt-1 text-[9px] text-[#94A3B8]">{skill.category}</p>
          </div>
          <span className="font-mono-code shrink-0 border border-[#1F9D8B] bg-[#133834] px-2 py-0.5 text-[11px] font-medium text-[#1F9D8B]">
            ~{skill.indexTokens} tok
          </span>
        </div>

        <p className="text-sm leading-relaxed text-[#94A3B8]">{skill.description}</p>
      </div>

      <div className="flex flex-col gap-3 border-t border-[#3B4656] pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {skill.subagents.length > 0 ? (
            skill.subagents.map((ownerId) => (
              <Link
                key={ownerId}
                to={`/agents/${ownerId}`}
                className="hud-label border border-[#3B4656] bg-[#1A212B] px-2 py-1 text-[9px] text-[#F2F1EE] transition-colors hover:border-[#D4A037] hover:text-[#D4A037] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
              >
                {ownerId}
              </Link>
            ))
          ) : (
            <span className="hud-label border border-[#3B4656] bg-[#1A212B] px-2 py-1 text-[9px] text-[#60A5FA]">
              Direct / Orchestrator
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            ref={commandRef}
            className="font-mono-code text-xs font-semibold text-[#D4A037]"
          >
            {skill.command}
          </span>
          <button
            type="button"
            onClick={() => onCopy(skill, commandRef.current)}
            aria-label={`Copy ${skill.command}`}
            className="hud-label inline-flex items-center gap-1.5 border border-[#3B4656] bg-[#2B3440] px-2.5 py-1.5 text-[9px] text-[#F2F1EE] transition-colors hover:border-[#D4A037] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
          >
            {isCopied ? (
              <>
                <Check className="h-3 w-3 text-[#1F9D8B]" aria-hidden="true" />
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
          <p role="status" className="font-mono-code text-[11px] text-[#D4A037]">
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
      className={`tactile-card flex flex-col gap-5 rounded-2xl border p-6 transition-colors scroll-mt-28 md:p-7 ${
        highlighted
          ? "border-[#D4A037] bg-[#161C27]/95 ring-1 ring-[#D4A037]/50"
          : "border-[#2E384A] bg-[#11151E]/90 hover:border-[#475569] hover:bg-[#171E2B]/95"
      }`}
    >
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <Link
          to={`/agents/${agent.id}`}
          aria-label={`Inspect ${agent.name} subagent`}
          className="flex h-28 w-28 shrink-0 items-center justify-center transition-transform hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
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
            <h3 className="font-display text-xl font-bold text-[#F2F1EE]">
              <Link
                to={`/agents/${agent.id}`}
                className="transition-colors hover:text-[#D4A037] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
              >
                {agent.name}
              </Link>
            </h3>
            <span className={`hud-label border px-2 py-0.5 text-[9px] ${badge.className}`}>
              {badge.label}
            </span>
          </div>

          <p className="text-sm leading-relaxed text-[#94A3B8]">{agent.roleSummary}</p>

          {hasSandboxedRun && (
            <p className="font-mono-code text-[11px] text-[#1F9D8B]">
              Includes sandboxed run_command (no file-edit tools)
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-[#3B4656] pt-4">
        <p className="hud-label text-[9px] text-[#94A3B8]">
          Declared tools ({agent.tools.length})
        </p>
        <div className="flex flex-wrap gap-1.5">
          {agent.tools.map((tool) => (
            <span
              key={tool}
              className="font-mono-code border border-[#3B4656] bg-[#1A212B] px-2 py-1 text-[11px] text-[#F2F1EE]"
            >
              {tool}
            </span>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-[#3B4656] pt-4">
        <div className="flex items-center justify-between gap-2">
          <p className="hud-label text-[9px] text-[#94A3B8]">
            Bound skills ({agent.boundSkills.length})
          </p>
          <Link
            to={`/agents/${agent.id}`}
            className="hud-label inline-flex items-center gap-1 text-[9px] text-[#D4A037] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
          >
            Profile
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {agent.boundSkills.map((skillId) => (
            <Link
              key={skillId}
              to={`/catalog?tab=skills#${skillId}`}
              className="font-mono-code border border-[#3B4656] bg-[#2B3440] px-2.5 py-1 text-[11px] text-[#D4A037] transition-colors hover:border-[#D4A037] hover:bg-[#3B2E12] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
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
      <div className="overflow-x-auto rounded-2xl border border-[#2E384A] bg-[#10141D]/92">
      <table
        aria-label="Tool permission matrix"
        className="w-full min-w-[720px] border-collapse text-left"
      >
        <thead>
          <tr className="border-b border-[#3B4656] bg-[#1A212B]">
            <th scope="col" className="hud-label px-5 py-3.5 text-[#F2F1EE]">
              Subagent
            </th>
            <th scope="col" className="hud-label px-4 py-3.5 text-[#94A3B8]">
              Permission
            </th>
            {tools.map((tool) => (
              <th
                key={tool}
                scope="col"
                className="font-mono-code px-3 py-3.5 text-center text-[11px] font-medium text-[#94A3B8]"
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
                className="border-b border-[#3B4656] transition-colors last:border-b-0 hover:bg-[#1A212B]"
              >
                <th scope="row" className="px-5 py-3 font-medium whitespace-nowrap">
                  <Link
                    to={`/agents/${agent.id}`}
                    className="font-display text-sm font-bold text-[#F2F1EE] transition-colors hover:text-[#D4A037] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
                  >
                    {agent.name}
                  </Link>
                </th>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span
                    className={`hud-label inline-block border px-2 py-0.5 text-[9px] ${badge.className}`}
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
                            isMutating ? "text-[#D4A037]" : "text-[#1F9D8B]"
                          }`}
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          <span className="sr-only">Allowed</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center text-[#3B4656]">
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

        <div className="border-b border-[#3B4656]/70 bg-[#0D1017]/90 px-6 py-12 md:px-14 md:py-16">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-[720px]">
              <HeadingTag className="font-display text-3xl font-bold text-[#F2F1EE] sm:text-4xl">
                Skills &amp; Subagents Catalog
              </HeadingTag>
              <p className="mt-3 text-base leading-relaxed text-[#94A3B8]">
                Browse every build-time synced slash command, Progressive Disclosure Index
                token weight, and Subagent tool permission boundary on the shipped{" "}
                <span className="font-mono-code text-[#F2F1EE]">main</span> branch.
              </p>
              {embedded && (
                <Link
                  to="/catalog"
                  className="hud-label mt-4 inline-block text-[#D4A037] hover:underline"
                >
                  Open full catalog →
                </Link>
              )}
            </div>

            <div className="grid grid-cols-3 gap-px border border-[#3B4656] bg-[#3B4656] sm:w-auto">
              <div className="bg-[#1A212B] px-5 py-3.5">
                <p className="font-mono-code text-lg font-semibold text-[#F2F1EE]">
                  {catalog.totals.skillCount}
                </p>
                <p className="hud-label text-[9px] text-[#94A3B8]">Skills</p>
              </div>
              <div className="bg-[#1A212B] px-5 py-3.5">
                <p className="font-mono-code text-lg font-semibold text-[#F2F1EE]">
                  {catalog.totals.subagentCount}
                </p>
                <p className="hud-label text-[9px] text-[#94A3B8]">Subagents</p>
              </div>
              <div className="bg-[#1A212B] px-5 py-3.5">
                <p className="font-mono-code text-lg font-semibold text-[#1F9D8B]">
                  ~{catalog.totals.indexTokenTotal}
                </p>
                <p className="hud-label text-[9px] text-[#94A3B8]">Index tok</p>
              </div>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Catalog views"
            className="mt-8 inline-flex border border-[#3B4656] bg-[#1A212B]"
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
              className={`hud-label px-6 py-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4A037] ${
                activeTab === "skills"
                  ? "border-b-2 border-[#D4A037] bg-[#2B3440] text-[#D4A037]"
                  : "text-[#94A3B8] hover:bg-[#2B3440]/60 hover:text-[#F2F1EE]"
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
              className={`hud-label border-l border-[#3B4656] px-6 py-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4A037] ${
                activeTab === "agents"
                  ? "border-b-2 border-[#D4A037] bg-[#2B3440] text-[#D4A037]"
                  : "text-[#94A3B8] hover:bg-[#2B3440]/60 hover:text-[#F2F1EE]"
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
              <div className="flex flex-col gap-5 rounded-2xl border border-[#2E384A] bg-[#10141D]/92 p-5 md:p-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_240px]">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${p}catalog-search`} className="hud-label text-[9px] text-[#94A3B8]">
                    Search skills
                  </label>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                      aria-hidden="true"
                    />
                    <input
                      id={`${p}catalog-search`}
                      type="search"
                      value={queryParam}
                      onChange={(e) => updateParams({ q: e.target.value || null })}
                      placeholder="Filter by name, /command, or description..."
                      className="w-full border border-[#3B4656] bg-[#121316] py-2.5 pl-9 pr-9 text-sm text-[#F2F1EE] placeholder:text-[#94A3B8]/70 focus-visible:border-[#D4A037] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4A037]"
                    />
                    {queryParam && (
                      <button
                        type="button"
                        onClick={() => updateParams({ q: null })}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#94A3B8] hover:text-[#F2F1EE] focus-visible:outline-2 focus-visible:outline-[#D4A037]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${p}subagent-filter`} className="hud-label text-[9px] text-[#94A3B8]">
                    Subagent
                  </label>
                  <select
                    id={`${p}subagent-filter`}
                    value={subagentParam}
                    onChange={(e) => updateParams({ subagent: e.target.value || null })}
                    className="w-full border border-[#3B4656] bg-[#121316] px-3 py-2.5 text-sm text-[#F2F1EE] focus-visible:border-[#D4A037] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4A037]"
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
                    className={`hud-label border px-3 py-1.5 text-[9px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037] ${
                      !categoryParam
                        ? "border-[#F2F1EE] bg-[#F2F1EE] text-[#0B0B0C]"
                        : "border-[#3B4656] bg-[#121316] text-[#94A3B8] hover:border-[#F2F1EE] hover:text-[#F2F1EE]"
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
                        className={`hud-label border px-3 py-1.5 text-[9px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037] ${
                          isActive
                            ? "border-[#F2F1EE] bg-[#F2F1EE] text-[#0B0B0C]"
                            : "border-[#3B4656] bg-[#121316] text-[#94A3B8] hover:border-[#F2F1EE] hover:text-[#F2F1EE]"
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-4">
                  <p aria-live="polite" className="hud-label text-[9px] text-[#94A3B8]">
                    Showing {filteredSkills.length} of {catalog.totals.skillCount} skills
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="hud-label inline-flex items-center gap-1.5 text-[9px] text-[#D4A037] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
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
                <div className="grid w-full grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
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
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-4 border-b border-[#3B4656] bg-[#121316] px-6 py-16 text-center">
                <p className="font-display text-lg font-bold text-[#F2F1EE]">
                  No skills match your active filters
                </p>
                <p className="max-w-[440px] text-sm text-[#94A3B8]">
                  Try broadening your keyword search, switching category chips, or resetting
                  all filters to inspect all {catalog.totals.skillCount} skills.
                </p>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="hud-label inline-flex items-center gap-2 border border-[#D4A037] bg-[#3B2E12] px-4 py-2 text-[10px] text-[#D4A037] transition-colors hover:bg-[#D4A037] hover:text-[#121316] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037]"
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
              <div className="grid w-full grid-cols-1 gap-6 lg:grid-cols-2">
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
