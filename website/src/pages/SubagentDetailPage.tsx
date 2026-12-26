import { useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { Check, Copy } from "lucide-react";
import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";
import { AGENT_METADATA, assetUrl, catalog, lanes } from "../lib/catalog";
import { useClipboard } from "../lib/useClipboard";

const TOOL_DESCRIPTIONS: Record<string, { label: string; color: string }> = {
  read_file: { label: "Read source files & docs", color: "text-[#1F9D8B]" },
  search_web: { label: "Query external primary sources", color: "text-[#60A5FA]" },
  run_command: { label: "Execute sandboxed CLI commands", color: "text-[#1F9D8B]" },
  write_file: { label: "Create new files or reports", color: "text-[#D4A037]" },
  edit_file: { label: "Modify existing repository files", color: "text-[#D4A037]" },
  invoke_subagent: { label: "Dispatch isolated subagents", color: "text-[#60A5FA]" },
};

export function SubagentDetailPage() {
  const { agentId } = useParams<{ agentId: string }>();
  const { copiedKey, fallbackKey, copy } = useClipboard();
  const commandRefs = useRef<Record<string, HTMLElement | null>>({});

  const agent = catalog.subagents.find((a) => a.id === agentId);
  if (!agent) {
    return (
      <WorkbenchShell sections={[{ id: "not-found", number: "01", label: "Not Found" }]}>
        <section id="not-found">
          <SectionEyebrow number="01" title="Subagent Not Found" meta="/agents" />
          <div className="neu-surface flex flex-col items-start gap-4 rounded-[20px] p-8 md:p-10">
            <h1 className="font-display text-3xl font-bold text-[#F2F1EE]">
              Unknown subagent: {agentId}
            </h1>
            <p className="max-w-[540px] text-sm text-[#94A3B8]">
              No subagent with that identifier ships on the main branch. Browse the full
              roster below.
            </p>
            <Link
              to="/catalog?tab=agents"
              className="hud-label neu-cta rounded-xl px-4 py-2 font-semibold hover:opacity-95"
            >
              View Subagent Roster
            </Link>
          </div>
        </section>
      </WorkbenchShell>
    );
  }
  const meta = AGENT_METADATA[agent.id] || {
    accent: "#D4A037",
    useFor: agent.roleSummary,
    avoid: "Work outside this subagent's declared boundary.",
    floatClass: "agent-float-a",
    delay: "0s",
  };

  const boundSkillEntries = agent.boundSkills
    .map((id) => catalog.skills.find((s) => s.id === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  const participatingStages = lanes.flatMap((lane) =>
    lane.stages
      .filter((stage) => stage.assignedSubagent === agent.id)
      .map((stage) => ({ laneName: lane.name, laneId: lane.id, stage }))
  );

  const sections = [
    { id: "agent-profile", number: "01", label: agent.name },
    { id: "permissions", number: "02", label: "Permissions" },
    { id: "bound-skills", number: "03", label: "Skills" },
    { id: "workflows", number: "04", label: "Workflows" },
    { id: "roster", number: "05", label: "Roster" },
  ];

  const permissionLabel = agent.reportOnlyWriter
    ? "Write-capable · Report-only"
    : agent.permissionTier === "read-only"
      ? "Read-only"
      : "Write-capable";

  return (
    <WorkbenchShell sections={sections}>
      <section id="agent-profile">
        <SectionEyebrow
          number="01"
          title={agent.name}
          meta={`Subagent · ${boundSkillEntries.length} skills · ${agent.tools.length} tools`}
        />
        <div className="px-6 py-8 md:px-14 md:py-10">
          <div className="neu-surface grid w-full grid-cols-1 gap-6 overflow-hidden rounded-[20px] p-6 md:grid-cols-3 md:p-10">
            <div className="neu-well flex items-center justify-center rounded-xl p-8 md:p-10">
              <img
                src={assetUrl(agent.mascotAsset)}
                alt={`${agent.name} mascot`}
                decoding="async"
                className="agent-float-a h-52 w-52 object-contain drop-shadow-[0_14px_30px_rgba(0,0,0,0.5)]"
              />
            </div>
            <div className="flex flex-col justify-center gap-5 md:col-span-2 md:pl-4">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-4xl font-bold text-[#F2F1EE]">
                {agent.name}
              </h1>
              <span
                className={`hud-label neu-pill rounded-full px-3 py-1 text-[10px] ${
                  agent.permissionTier === "read-only"
                    ? "border-[#2DD4BF]/50 text-[#2DD4BF]"
                    : "border-[#D4A037]/50 text-[#D4A037]"
                }`}
              >
                {permissionLabel}
              </span>
            </div>
            <p className="max-w-[680px] text-base leading-relaxed text-[#94A3B8]">
              {agent.roleSummary}
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <span className="font-mono-code neu-well rounded-xl border-[#2DD4BF]/35 px-3.5 py-2 text-xs text-[#2DD4BF]">
                Use for: {meta.useFor}
              </span>
              <span className="font-mono-code neu-well rounded-xl border-[#E06C75]/35 px-3.5 py-2 text-xs text-[#E06C75]">
                Avoid: {meta.avoid}
              </span>
            </div>
          </div>
          </div>
        </div>
      </section>

      <section id="permissions">
        <SectionEyebrow
          number="02"
          title="Permissions & Tools"
          meta="Explicit tool boundary"
        />
        <div className="px-6 py-8 md:px-14">
          <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {agent.tools.map((tool) => {
              const info = TOOL_DESCRIPTIONS[tool] || {
                label: "Declared subagent tool",
                color: "text-[#F2F1EE]",
              };
              return (
                <div
                  key={tool}
                  className="tactile-card neu-surface-sm flex flex-col gap-1.5 rounded-[20px] p-5 hover:border-white/[0.1]"
                >
                  <span className={`font-mono-code text-xs font-semibold ${info.color}`}>
                    {tool}
                  </span>
                  <span className="text-xs leading-relaxed text-[#94A3B8]">{info.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section id="bound-skills">
        <SectionEyebrow
          number="03"
          title={`Bound Skills (${boundSkillEntries.length})`}
          meta="Click to copy slash command"
        />
        <div className="px-6 py-8 md:px-14">
          <div className="grid w-full grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {boundSkillEntries.map((skill) => {
              const isCopied = copiedKey === skill.id;
              const isFallback = fallbackKey === skill.id;
              return (
                <div
                  key={skill.id}
                  className="tactile-card neu-surface-sm flex flex-col justify-between gap-4 rounded-[20px] p-5 transition-all hover:border-white/[0.1]"
                >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      ref={(el) => {
                        commandRefs.current[skill.id] = el;
                      }}
                      className="font-mono-code text-xs font-semibold text-[#D4A037]"
                    >
                      {skill.command}
                    </span>
                    <span className="font-mono-code text-[11px] text-[#1F9D8B]">
                      ~{skill.indexTokens} tok
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#94A3B8]">
                    {skill.description}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                  <Link
                    to={`/catalog?tab=skills#${skill.id}`}
                    className="hud-label text-[9px] text-[#94A3B8] hover:text-[#F2F1EE]"
                  >
                    In catalog
                  </Link>
                  <button
                    type="button"
                    onClick={() => copy(skill.command, skill.id, commandRefs.current[skill.id])}
                    className="hud-label neu-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1 text-[9px] text-[#F2F1EE] hover:border-[#2DD4BF]/60"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3 w-3 text-[#1F9D8B]" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> {isFallback ? "Press Ctrl/Cmd+C to copy" : "Copy"}
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
          </div>
        </div>
      </section>

      <section id="workflows">
        <SectionEyebrow
          number="04"
          title="Workflow Participation"
          meta={`${participatingStages.length} assigned stage${participatingStages.length === 1 ? "" : "s"}`}
        />
        <div className="px-6 py-8 md:px-14">
          {participatingStages.length > 0 ? (
            <div className="grid w-full grid-cols-1 gap-5 md:grid-cols-3">
              {participatingStages.map(({ laneName, laneId, stage }) => (
                <Link
                  key={`${laneId}-${stage.id}`}
                  to={`/workflows?lane=${laneId}`}
                  className="tactile-card neu-surface-sm flex flex-col gap-2 rounded-[20px] p-5 transition-all hover:border-white/[0.1]"
                >
                  <span className="hud-label text-[9px] text-[#D4A037]">
                    {laneName}
                    {stage.goldfishGate ? " · Goldfish Gate" : ""}
                  </span>
                  <span className="font-display text-sm font-bold text-[#F2F1EE]">
                    {stage.title}
                  </span>
                  <span className="text-xs text-[#94A3B8]">{stage.purpose}</span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="neu-surface-sm rounded-[20px] p-6 text-sm text-[#94A3B8]">
              Dispatched on demand by the orchestrator when scoped tasks match this role.{" "}
              <Link to="/workflows" className="text-[#D4A037] hover:underline">
                Explore all Adaptive Workflow Lanes
              </Link>
              .
            </div>
          )}
        </div>
      </section>

      <section id="roster">
        <SectionEyebrow number="05" title="The Roster" meta="Switch subagent" />
        <div className="px-6 py-8 md:px-14">
          <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {catalog.subagents.map((sibling) => {
              const isCurrent = sibling.id === agent.id;
              return (
                <Link
                  key={sibling.id}
                  to={`/agents/${sibling.id}`}
                  className={`flex items-center gap-2.5 rounded-xl p-3.5 transition-all ${
                    isCurrent
                      ? "neu-inset border-[#2DD4BF]/55"
                      : "neu-btn"
                  }`}
                >
                <img
                  src={assetUrl(sibling.mascotAsset)}
                  alt={`${sibling.name} thumbnail`}
                  loading="lazy"
                  decoding="async"
                  className="h-9 w-9 shrink-0 object-contain"
                />
                <span
                  className={`hud-label text-[9px] ${
                    isCurrent ? "font-bold text-[#D4A037]" : "text-[#94A3B8]"
                  }`}
                >
                  {sibling.name}
                </span>
              </Link>
            );
          })}
          </div>
        </div>
      </section>
    </WorkbenchShell>
  );
}
