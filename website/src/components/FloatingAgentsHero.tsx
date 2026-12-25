import { useState } from "react";
import { Link } from "react-router-dom";
import { AGENT_METADATA, assetUrl, catalog, lanes } from "../lib/catalog";

const LEFT_IDS = ["triage-agent", "researcher", "debugger"];
const RIGHT_IDS = ["architect", "implementer", "reviewer"];

export function FloatingAgentsHero() {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const byId = new Map(catalog.subagents.map((a) => [a.id, a]));
  const leftAgents = LEFT_IDS.map((id) => byId.get(id)).filter(Boolean);
  const rightAgents = RIGHT_IDS.map((id) => byId.get(id)).filter(Boolean);

  const indexPct = (
    (catalog.totals.indexTokenTotal / catalog.totals.referenceContextWindow) *
    100
  ).toFixed(2);

  const renderFloatingAgent = (agent: NonNullable<ReturnType<typeof byId.get>>, offsetClass: string) => {
    const meta = AGENT_METADATA[agent.id] || {
      accent: "#D4A037",
      useFor: agent.roleSummary,
      avoid: "",
      floatClass: "agent-float-a",
      delay: "0s",
    };
    const isHovered = hoveredId === agent.id;

    return (
      <Link
        key={agent.id}
        to={`/agents/${agent.id}`}
        aria-label={`Inspect ${agent.name} subagent`}
        onMouseEnter={() => setHoveredId(agent.id)}
        onMouseLeave={() => setHoveredId(null)}
        onFocus={() => setHoveredId(agent.id)}
        onBlur={() => setHoveredId(null)}
        style={{ animationDelay: meta.delay }}
        className={`agent-float-wrap group relative flex flex-col items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D4A037] ${meta.floatClass} ${offsetClass}`}
      >
        <span
          className={`hud-label pointer-events-none absolute -top-7 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap bg-[#F2F1EE] px-2.5 py-1 font-bold text-[#0B0B0C] transition-all duration-150 ${
            isHovered
              ? "translate-y-0 opacity-100"
              : "translate-y-1 opacity-0 group-hover:translate-y-0 group-hover:opacity-100"
          }`}
        >
          {agent.name}
        </span>
        <img
          src={assetUrl(agent.mascotAsset)}
          alt={`${agent.name} mascot`}
          className="h-32 w-32 object-contain transition-transform duration-200 group-hover:scale-110 xl:h-36 xl:w-36"
        />
      </Link>
    );
  };

  return (
    <section
      id="agents"
      className="relative flex min-h-[calc(100svh-6rem)] w-full flex-col items-center justify-center overflow-hidden bg-[#121316] px-6 py-12 md:px-10"
    >
      <div className="grid w-full max-w-[1180px] grid-cols-1 items-center gap-8 md:grid-cols-[1fr_minmax(320px,460px)_1fr]">
        {/* Left floating mascot column (frameless, no square boxes/padding) */}
        <div className="hidden flex-col items-start gap-10 md:flex">
          {leftAgents[0] && renderFloatingAgent(leftAgents[0], "ml-2")}
          {leftAgents[1] && renderFloatingAgent(leftAgents[1], "ml-20")}
          {leftAgents[2] && renderFloatingAgent(leftAgents[2], "ml-6")}
        </div>

        {/* Center main AEGIS logo + wordmark + CTAs + stats */}
        <div className="relative z-10 flex flex-col items-center text-center">
          <img
            src={assetUrl("AEGIS.png")}
            alt="AEGIS main emblem"
            className="mb-4 h-28 w-28 object-contain md:h-32 md:w-32"
          />
          <p className="hud-label mb-3 border border-[#3B4656] bg-[#1A212B] px-3 py-1 text-[#1F9D8B]">
            {catalog.totals.skillCount} Skills · {catalog.totals.subagentCount} Subagents ·{" "}
            {lanes.length} Lanes
          </p>
          <h1 className="font-display text-6xl font-bold tracking-[0.06em] text-[#F2F1EE] md:text-7xl">
            AEGIS
          </h1>
          <p className="mt-4 max-w-[400px] text-base leading-relaxed text-[#94A3B8]">
            Hover any floating agent mascot to reveal its name. Click to inspect its
            role, permissions, and bound skills.
          </p>

          <div className="mt-6 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
            <Link
              to="/guide"
              className="hud-label w-full bg-[#F2F1EE] px-5 py-3 text-center font-semibold text-[#0B0B0C] transition-opacity hover:opacity-85 sm:w-auto"
            >
              Start Beginner Guide
            </Link>
            <Link
              to="/install"
              className="hud-label w-full border border-[#3B4656] bg-[#1A212B] px-5 py-3 text-center text-[#F2F1EE] transition-colors hover:border-[#D4A037] sm:w-auto"
            >
              Install AEGIS
            </Link>
          </div>

          <div
            aria-label="Repository summary metrics"
            className="mt-8 grid w-full grid-cols-2 gap-px border border-[#3B4656] bg-[#3B4656] sm:grid-cols-4"
          >
            <div className="bg-[#1A212B] px-3 py-2.5">
              <p className="font-display text-lg font-bold text-[#F2F1EE]">
                {catalog.totals.skillCount}
              </p>
              <p className="hud-label text-[9px] text-[#94A3B8]">Skills</p>
            </div>
            <div className="bg-[#1A212B] px-3 py-2.5">
              <p className="font-display text-lg font-bold text-[#F2F1EE]">
                {catalog.totals.subagentCount}
              </p>
              <p className="hud-label text-[9px] text-[#94A3B8]">Subagents</p>
            </div>
            <div className="bg-[#1A212B] px-3 py-2.5">
              <p className="font-display text-lg font-bold text-[#F2F1EE]">
                {lanes.length}
              </p>
              <p className="hud-label text-[9px] text-[#94A3B8]">Lanes</p>
            </div>
            <div className="bg-[#1A212B] px-3 py-2.5">
              <p className="font-mono-code text-lg font-bold text-[#1F9D8B]">
                ~{catalog.totals.indexTokenTotal.toLocaleString()}
              </p>
              <p className="hud-label text-[9px] text-[#94A3B8]">{indexPct}% of 128k</p>
            </div>
          </div>
        </div>

        {/* Right floating mascot column (frameless, no square boxes/padding) */}
        <div className="hidden flex-col items-end gap-10 md:flex">
          {rightAgents[0] && renderFloatingAgent(rightAgents[0], "mr-8")}
          {rightAgents[1] && renderFloatingAgent(rightAgents[1], "mr-20")}
          {rightAgents[2] && renderFloatingAgent(rightAgents[2], "mr-4")}
        </div>
      </div>

      {/* Mobile frameless floating mascot grid */}
      <div className="mt-10 grid w-full max-w-sm grid-cols-3 gap-6 md:hidden">
        {catalog.subagents.map((agent, idx) => {
          const floatClass =
            idx % 3 === 0 ? "agent-float-a" : idx % 3 === 1 ? "agent-float-b" : "agent-float-c";
          return (
            <Link
              key={agent.id}
              to={`/agents/${agent.id}`}
              aria-label={`Inspect ${agent.name} subagent`}
              className={`agent-float-wrap flex flex-col items-center gap-1 ${floatClass}`}
            >
              <img
                src={assetUrl(agent.mascotAsset)}
                alt={`${agent.name} mascot`}
                className="h-20 w-20 object-contain"
              />
              <span className="hud-label text-[9px] text-[#94A3B8]">{agent.name}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
