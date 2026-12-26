import { useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { Check, Copy } from "lucide-react";
import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";
import { AGENT_METADATA, assetUrl, catalog, lanes } from "../lib/catalog";
import { useClipboard } from "../lib/useClipboard";

const TOOL_DESCRIPTIONS: Record<string, { label: string; color: string }> = {
  read_file: { label: "Read source files & docs", color: "text-[#DCDCD8]" },
  search_web: { label: "Query external primary sources", color: "text-[rgba(220,220,216,0.72)]" },
  run_command: { label: "Execute sandboxed CLI commands", color: "text-[#DCDCD8]" },
  write_file: { label: "Create new files or reports", color: "text-[rgba(220,220,216,0.72)]" },
  edit_file: { label: "Modify existing repository files", color: "text-[rgba(220,220,216,0.72)]" },
  invoke_subagent: { label: "Dispatch isolated subagents", color: "text-[rgba(220,220,216,0.72)]" },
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
          <div className="wb-surface flex flex-col items-start gap-4 rounded-none p-8 md:p-10">
            <h1 className="font-display text-3xl font-medium tracking-[-0.02em] text-[#DCDCD8]">
              Unknown subagent: {agentId}
            </h1>
            <p className="max-w-[540px] text-sm text-[rgba(220,220,216,0.58)]">
              No subagent with that identifier ships on the main branch. Browse the full
              roster below.
            </p>
            <Link
              to="/catalog?tab=agents"
              className="hud-label wb-cta rounded-none px-4 py-2 font-semibold hover:opacity-95"
            >
              View Subagent Roster
            </Link>
          </div>
        </section>
      </WorkbenchShell>
    );
  }
  const meta = AGENT_METADATA[agent.id] || {
    accent: "#DCDCD8",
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
          <div className="wb-surface grid w-full grid-cols-1 gap-6 overflow-hidden rounded-none p-6 md:grid-cols-3 md:p-10">
            <div className="wb-well flex items-center justify-center rounded-none p-8 md:p-10">
              <img
                src={assetUrl(agent.mascotAsset)}
                alt={`${agent.name} mascot`}
                decoding="async"
                className="agent-float-a h-52 w-52 object-contain drop-shadow-[0_14px_30px_rgba(0,0,0,0.45)]"
              />
            </div>
            <div className="flex flex-col justify-center gap-5 md:col-span-2 md:pl-4">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-4xl font-medium leading-[1.02] tracking-[-0.035em] text-[#DCDCD8] sm:text-5xl md:text-6xl">
                {agent.name}
              </h1>
              <span
                className={`hud-label rounded-none px-3 py-1 text-[10px] ${
                  agent.permissionTier === "read-only"
                    ? "border border-[rgba(220,220,216,0.2)] bg-[rgba(220,220,216,0.08)] text-[#DCDCD8]"
                    : "wb-pill text-[rgba(220,220,216,0.68)]"
                }`}
              >
                {permissionLabel}
              </span>
            </div>
            <p className="max-w-[680px] text-base leading-relaxed text-[rgba(220,220,216,0.58)]">
              {agent.roleSummary}
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <span className="font-mono-code wb-well rounded-none px-3.5 py-2 text-xs text-[#DCDCD8]">
                Use for: {meta.useFor}
              </span>
              <span className="font-mono-code wb-well rounded-none px-3.5 py-2 text-xs text-[rgba(220,220,216,0.62)]">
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
          <div className="grid w-full grid-cols-1 gap-px border border-[rgba(220,220,216,0.11)] bg-[rgba(220,220,216,0.11)] sm:grid-cols-2 lg:grid-cols-5">
            {agent.tools.map((tool) => {
              const info = TOOL_DESCRIPTIONS[tool] || {
                label: "Declared subagent tool",
                color: "text-[#DCDCD8]",
              };
              return (
                <div
                  key={tool}
                  className="tactile-card flex flex-col gap-1.5 rounded-none bg-[#16171B] p-5 hover:bg-[#1C1D22]"
                >
                  <span className={`font-mono-code text-xs font-semibold ${info.color}`}>
                    {tool}
                  </span>
                  <span className="text-xs leading-relaxed text-[rgba(220,220,216,0.58)]">{info.label}</span>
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
          <div className="grid w-full grid-cols-1 gap-px border border-[rgba(220,220,216,0.11)] bg-[rgba(220,220,216,0.11)] sm:grid-cols-2 lg:grid-cols-4">
            {boundSkillEntries.map((skill) => {
              const isCopied = copiedKey === skill.id;
              const isFallback = fallbackKey === skill.id;
              return (
                <div
                  key={skill.id}
                  className="tactile-card flex flex-col justify-between gap-4 rounded-none bg-[#16171B] p-5 transition-colors hover:bg-[#1C1D22]"
                >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      ref={(el) => {
                        commandRefs.current[skill.id] = el;
                      }}
                      className="font-mono-code text-xs font-semibold text-[#DCDCD8]"
                    >
                      {skill.command}
                    </span>
                    <span className="font-mono-code text-[11px] text-[rgba(220,220,216,0.58)]">
                      ~{skill.indexTokens} tok
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[rgba(220,220,216,0.58)]">
                    {skill.description}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-[rgba(220,220,216,0.11)] pt-2.5">
                  <Link
                    to={`/catalog?tab=skills#${skill.id}`}
                    className="hud-label text-[9px] text-[rgba(220,220,216,0.58)] hover:text-[#DCDCD8]"
                  >
                    In catalog
                  </Link>
                  <button
                    type="button"
                    onClick={() => copy(skill.command, skill.id, commandRefs.current[skill.id])}
                    className="hud-label wb-btn inline-flex items-center gap-1.5 rounded-none px-3 py-1 text-[9px] text-[#DCDCD8] hover:border-[rgba(220,220,216,0.22)]"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3 w-3 text-[#DCDCD8]" /> Copied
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
            <div className="grid w-full grid-cols-1 gap-px border border-[rgba(220,220,216,0.11)] bg-[rgba(220,220,216,0.11)] md:grid-cols-3">
              {participatingStages.map(({ laneName, laneId, stage }) => (
                <Link
                  key={`${laneId}-${stage.id}`}
                  to={`/workflows?lane=${laneId}`}
                  className="tactile-card flex flex-col gap-2 rounded-none bg-[#16171B] p-5 transition-colors hover:bg-[#1C1D22]"
                >
                  <span className="hud-label text-[9px] text-[rgba(220,220,216,0.58)]">
                    {laneName}
                    {stage.goldfishGate ? " · Goldfish Gate" : ""}
                  </span>
                  <span className="font-display text-sm font-medium text-[#DCDCD8]">
                    {stage.title}
                  </span>
                  <span className="text-xs text-[rgba(220,220,216,0.58)]">{stage.purpose}</span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="wb-surface-sm rounded-none p-6 text-sm text-[rgba(220,220,216,0.58)]">
              Dispatched on demand by the orchestrator when scoped tasks match this role.{" "}
              <Link to="/workflows" className="text-[#DCDCD8] underline hover:opacity-80">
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
          <div className="grid w-full grid-cols-2 gap-px border border-[rgba(220,220,216,0.11)] bg-[rgba(220,220,216,0.11)] sm:grid-cols-3 lg:grid-cols-6">
            {catalog.subagents.map((sibling) => {
              const isCurrent = sibling.id === agent.id;
              return (
                <Link
                  key={sibling.id}
                  to={`/agents/${sibling.id}`}
                  className={`tactile-card flex items-center gap-2.5 rounded-none p-3.5 transition-colors ${
                    isCurrent
                      ? "active-top-cyan border-0 border-t-[3px] border-t-[#4FA8A8]"
                      : "bg-[#16171B] hover:bg-[#1C1D22]"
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
                    isCurrent ? "font-bold text-[#DCDCD8]" : "text-[rgba(220,220,216,0.58)]"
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
