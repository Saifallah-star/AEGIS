import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { WorkbenchShell, SectionEyebrow } from "../components/WorkbenchShell";
import { useClipboard } from "../lib/useClipboard";

type InstallMode = "global" | "local";

interface InstallOption {
  id: InstallMode;
  label: string;
  badge: string;
  summary: string;
  agentPrompt: string;
  afterPromptNote: string;
  shellCommands: string;
  afterShellNote: string;
}

const INSTALL_SECTIONS = [
  { id: "install", number: "01", label: "Install" },
  { id: "optional-verify", number: "02", label: "Optional & Verify" },
];

const GLOBAL_AGENT_PROMPT = `Install AEGIS globally from https://github.com/Saifallah-star/AEGIS:
1. Clone the repository into a temporary directory.
2. Copy .agents/skills/* into ~/.gemini/antigravity-cli/skills/ and .agents/agents/* into ~/.gemini/antigravity-cli/agents/.
3. Delete the temporary clone directory.`;

const GLOBAL_SHELL_COMMANDS = `TMP_AEGIS="$(mktemp -d)"
git clone --depth 1 https://github.com/Saifallah-star/AEGIS.git "$TMP_AEGIS"

mkdir -p ~/.gemini/antigravity-cli/skills ~/.gemini/antigravity-cli/agents
cp -r "$TMP_AEGIS/.agents/skills/"* ~/.gemini/antigravity-cli/skills/
cp -r "$TMP_AEGIS/.agents/agents/"* ~/.gemini/antigravity-cli/agents/

rm -rf "$TMP_AEGIS"`;

const LOCAL_AGENT_PROMPT = `Install AEGIS locally into this repository from https://github.com/Saifallah-star/AEGIS:
1. Clone the repository into a temporary directory.
2. Copy .agents/skills/ and .agents/agents/ into ./.agents/.
3. Delete the temporary clone directory.
4. Tell me when ready so I can run /aegis-setup.`;

const LOCAL_SHELL_COMMANDS = `TMP_AEGIS="$(mktemp -d)"
git clone --depth 1 https://github.com/Saifallah-star/AEGIS.git "$TMP_AEGIS"

mkdir -p .agents
cp -r "$TMP_AEGIS/.agents/agents" "$TMP_AEGIS/.agents/skills" .agents/

rm -rf "$TMP_AEGIS"`;

const EGM_INSTALL_COMMAND =
  "agy plugin install https://github.com/google/elephant-goldfish-model";
const SETUP_COMMAND = "/aegis-setup";
const VALIDATE_COMMAND = "python3 scripts/validate_skills.py --strict";

const INSTALL_OPTIONS: InstallOption[] = [
  {
    id: "global",
    label: "Global Machine Installation (Recommended)",
    badge: "Multi-Repo",
    summary:
      "Install AEGIS once into your user Antigravity directory and configure any project with /aegis-setup — zero files copied into target repos.",
    agentPrompt: GLOBAL_AGENT_PROMPT,
    afterPromptNote:
      "Then open any project repository and run /aegis-setup. It configures issue tracking, triage labels, and domain docs without copying any files into that project.",
    shellCommands: GLOBAL_SHELL_COMMANDS,
    afterShellNote: "Then run /aegis-setup inside any target repository.",
  },
  {
    id: "local",
    label: "Per-Project Installation",
    badge: "Self-Contained",
    summary:
      "Vendor AEGIS directly into ./.agents/ so teammates get the exact same skills and subagents as soon as they clone the repository.",
    agentPrompt: LOCAL_AGENT_PROMPT,
    afterPromptNote:
      "Then run /aegis-setup inside the target project to configure issue tracking, triage labels, and domain doc layout.",
    shellCommands: LOCAL_SHELL_COMMANDS,
    afterShellNote: "Then run /aegis-setup inside the target repository.",
  },
];

interface CopyButtonProps {
  label: string;
  ariaLabel: string;
  copied: boolean;
  failed: boolean;
  onClick: () => void;
}

function CopyButton({
  label,
  ariaLabel,
  copied,
  failed,
  onClick,
}: CopyButtonProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {failed && (
        <span className="hud-label text-[10px] text-[#E06C75]">
          Press Ctrl/Cmd+C to copy
        </span>
      )}
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={`hud-label inline-flex items-center gap-1.5 border px-3 py-1.5 text-[10px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A037] ${
          copied
            ? "border-[#1F9D8B] bg-[#133834] text-[#1F9D8B]"
            : "border-[#3B4656] bg-[#2B3440] text-[#F2F1EE] hover:bg-[#F2F1EE] hover:text-[#0B0B0C]"
        }`}
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            Copied
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </>
        )}
      </button>
    </div>
  );
}

export function InstallContent({ embedded = false }: { embedded?: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [localMode, setLocalMode] = useState<InstallMode>("global");
  const modeParam = searchParams.get("mode");
  const activeMode: InstallMode = embedded
    ? localMode
    : modeParam === "local"
      ? "local"
      : "global";

  const [openShellByMode, setOpenShellByMode] = useState<
    Record<InstallMode, boolean>
  >({
    global: false,
    local: false,
  });

  const { copiedKey, fallbackKey, copy } = useClipboard();

  const tabRefs = useRef<Record<InstallMode, HTMLButtonElement | null>>({
    global: null,
    local: null,
  });
  const promptRef = useRef<HTMLPreElement | null>(null);
  const shellRef = useRef<HTMLPreElement | null>(null);
  const egmRef = useRef<HTMLElement | null>(null);
  const setupRef = useRef<HTMLElement | null>(null);
  const validateRef = useRef<HTMLElement | null>(null);

  const activeOption =
    INSTALL_OPTIONS.find((option) => option.id === activeMode) ??
    INSTALL_OPTIONS[0];
  const isShellOpen = openShellByMode[activeMode];

  const selectMode = (nextMode: InstallMode, moveFocus = false) => {
    if (embedded) {
      setLocalMode(nextMode);
    } else {
      setSearchParams({ mode: nextMode }, { replace: true });
    }
    if (moveFocus) {
      tabRefs.current[nextMode]?.focus();
    }
  };

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % INSTALL_OPTIONS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + INSTALL_OPTIONS.length) % INSTALL_OPTIONS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = INSTALL_OPTIONS.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      selectMode(INSTALL_OPTIONS[nextIndex].id, true);
    }
  };

  const toggleShellCommands = () => {
    setOpenShellByMode((prev) => ({
      ...prev,
      [activeMode]: !prev[activeMode],
    }));
  };

  const p = embedded ? "home-install-" : "";
  const HeadingTag = embedded ? "h2" : "h1";

  return (
    <>
      <section id={embedded ? "home-install" : "install"}>
        {!embedded && (
          <SectionEyebrow
            number="01"
            title="Install"
            meta="Global or per-project setup"
          />
        )}

        <div className="bg-[#0C0E14]/90 px-6 py-12 md:px-14 md:py-16">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <HeadingTag className="font-display text-3xl font-bold text-[#F2F1EE] md:text-4xl">
                Install AEGIS
              </HeadingTag>
              <p className="mt-3 max-w-[700px] text-base leading-relaxed text-[#94A3B8]">
                Choose Global Machine Installation to install once and configure any
                repository with{" "}
                <code className="font-mono-code text-[#F2F1EE]">/aegis-setup</code>,
                or Per-Project Installation to vendor skills and subagents directly
                into a repo for your team.
              </p>
            </div>
            {embedded && (
              <Link to="/install" className="hud-label shrink-0 text-[#D4A037] hover:underline">
                Open full install page →
              </Link>
            )}
          </div>
        </div>

        <div className="px-6 py-8 md:px-14 md:py-10">
          {/* Tier 1: Prominent Mode Selector Cards */}
          <div
            role="tablist"
            aria-label="Installation mode"
            className="grid w-full grid-cols-1 gap-5 sm:grid-cols-2"
          >
            {INSTALL_OPTIONS.map((option, index) => {
              const isSelected = option.id === activeMode;
              return (
                <button
                  key={option.id}
                  ref={(el) => {
                    tabRefs.current[option.id] = el;
                  }}
                  id={`${p}tab-${option.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`${p}panel-${option.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => selectMode(option.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={`tactile-card flex items-center justify-between gap-3 rounded-2xl px-6 py-6 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF] md:px-8 ${
                    isSelected
                      ? "bg-[#191D28] text-[#F2F1EE] shadow-[0_12px_28px_rgba(0,0,0,0.45),inset_0_2px_0_0_#2DD4BF]"
                      : "bg-[#14171F] text-[#94A3B8] shadow-[0_4px_16px_rgba(0,0,0,0.3)] hover:bg-[#191D28] hover:text-[#F2F1EE]"
                  }`}
                >
                  <span className="font-display text-base font-bold md:text-lg">
                    {option.label}
                  </span>
                  <span
                    className={`hud-label shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] ${
                      isSelected
                        ? "border-[#D4A037] bg-[#3B2E12] text-[#D4A037]"
                        : "border-[#3B4656] text-[#94A3B8]"
                    }`}
                  >
                    {option.badge}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Tier 2: Framed Nested Setup Panel */}
          <div
            id={`${p}panel-${activeOption.id}`}
            role="tabpanel"
            aria-labelledby={`${p}tab-${activeOption.id}`}
            className="mt-6 rounded-2xl bg-[#14171F] p-6 shadow-[0_8px_28px_rgba(0,0,0,0.42)] md:p-8"
          >
          <p className="max-w-[760px] text-sm leading-relaxed text-[#94A3B8]">
            {activeOption.summary}
          </p>

          <div className="mt-6 border border-[#3B4656] bg-[#121316]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#3B4656] px-5 py-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#F2F1EE]">
                  Agent Prompt
                </h2>
                <p className="hud-label text-[10px] text-[#1F9D8B]">
                  Step 1 · Fastest setup — paste into your agent
                </p>
              </div>
              <CopyButton
                label="Copy prompt"
                ariaLabel="Copy agent prompt"
                copied={copiedKey === `prompt-${activeOption.id}`}
                failed={fallbackKey === `prompt-${activeOption.id}`}
                onClick={() =>
                  copy(
                    activeOption.agentPrompt,
                    `prompt-${activeOption.id}`,
                    promptRef.current
                  )
                }
              />
            </div>
            <pre
              ref={promptRef}
              className="font-mono-code overflow-x-auto whitespace-pre-wrap px-5 py-4 text-xs leading-relaxed text-[#F2F1EE] sm:text-sm"
            >
              <code>{activeOption.agentPrompt}</code>
            </pre>
            <div className="border-t border-[#3B4656] bg-[#1A212B]/60 px-5 py-3 text-xs text-[#94A3B8]">
              {activeOption.afterPromptNote}
            </div>
          </div>

          <div className="mt-5 border border-[#3B4656] bg-[#121316]">
            <button
              type="button"
              aria-expanded={isShellOpen}
              aria-controls={`${p}manual-shell-${activeOption.id}`}
              onClick={toggleShellCommands}
              className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[#2B3440]/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4A037]"
            >
              <span className="flex items-center gap-2.5">
                {isShellOpen ? (
                  <ChevronDown
                    className="h-4 w-4 text-[#D4A037]"
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronRight
                    className="h-4 w-4 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                )}
                <Terminal
                  className="h-4 w-4 text-[#94A3B8]"
                  aria-hidden="true"
                />
                <span className="font-display text-sm font-bold text-[#F2F1EE]">
                  Manual shell commands
                </span>
              </span>
              <span className="hud-label text-[10px] text-[#94A3B8]">
                {isShellOpen ? "Hide bash" : "Expand bash"}
              </span>
            </button>

            {isShellOpen && (
              <div
                id={`${p}manual-shell-${activeOption.id}`}
                className="border-t border-[#3B4656]"
              >
                <div className="flex items-center justify-between gap-3 border-b border-[#3B4656] px-5 py-2.5">
                  <span className="hud-label text-[10px] text-[#94A3B8]">
                    Bash · {activeOption.label}
                  </span>
                  <CopyButton
                    label="Copy commands"
                    ariaLabel="Copy shell commands"
                    copied={copiedKey === `shell-${activeOption.id}`}
                    failed={fallbackKey === `shell-${activeOption.id}`}
                    onClick={() =>
                      copy(
                        activeOption.shellCommands,
                        `shell-${activeOption.id}`,
                        shellRef.current
                      )
                    }
                  />
                </div>
                <pre
                  ref={shellRef}
                  className="font-mono-code overflow-x-auto px-5 py-4 text-xs leading-relaxed text-[#F2F1EE] sm:text-sm"
                >
                  <code>{activeOption.shellCommands}</code>
                </pre>
                <div className="border-t border-[#3B4656] bg-[#1A212B]/60 px-5 py-3 text-xs text-[#94A3B8]">
                  {activeOption.afterShellNote}
                </div>
              </div>
            )}
          </div>
        </div>
        </div>
      </section>

      <section id={embedded ? "home-optional-verify" : "optional-verify"}>
        {!embedded && (
          <SectionEyebrow
            number="02"
            title="Optional & Verify"
            meta="EGM plugin · Setup · Strict validator"
          />
        )}

        <div className="px-6 py-8 md:px-14 md:py-10">
          <div className="grid w-full grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="tactile-card flex flex-col gap-5 rounded-2xl bg-[#14171F] p-7 shadow-[0_6px_24px_rgba(0,0,0,0.38)] md:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-[#F2F1EE]">
                Optional: Google EGM Plugin
              </h2>
              <span className="hud-label border border-[#60A5FA] bg-[#16273B] px-2 py-0.5 text-[10px] text-[#60A5FA]">
                Optional
              </span>
            </div>

            <p className="text-sm leading-relaxed text-[#94A3B8]">
              AEGIS works identically out of the box using its built-in
              zero-context{" "}
              <code className="font-mono-code text-[#F2F1EE]">reviewer</code>{" "}
              subagent fallback for spec audits and drift checks. Install
              Google&apos;s Elephant-Goldfish Model plugin only if you also want{" "}
              <code className="font-mono-code text-[#F2F1EE]">/egm-review</code>{" "}
              and{" "}
              <code className="font-mono-code text-[#F2F1EE]">
                /egm-resolve
              </code>
              .
            </p>

            <div className="border border-[#3B4656] bg-[#121316]">
              <div className="flex items-center justify-between gap-3 border-b border-[#3B4656] px-4 py-2.5">
                <span className="hud-label text-[10px] text-[#94A3B8]">
                  Bash
                </span>
                <CopyButton
                  label="Copy"
                  ariaLabel="Copy EGM install command"
                  copied={copiedKey === "egm"}
                  failed={fallbackKey === "egm"}
                  onClick={() => copy(EGM_INSTALL_COMMAND, "egm", egmRef.current)}
                />
              </div>
              <pre className="font-mono-code overflow-x-auto px-4 py-3 text-xs text-[#F2F1EE] sm:text-sm">
                <code ref={egmRef}>{EGM_INSTALL_COMMAND}</code>
              </pre>
            </div>
          </div>

          <div className="tactile-card flex flex-col gap-5 rounded-2xl bg-[#14171F] p-7 shadow-[0_6px_24px_rgba(0,0,0,0.38)] md:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className="h-5 w-5 text-[#1F9D8B]"
                  aria-hidden="true"
                />
                <h2 className="font-display text-xl font-bold text-[#F2F1EE]">
                  Initialize &amp; Verify
                </h2>
              </div>
              <span className="hud-label border border-[#1F9D8B] bg-[#133834] px-2 py-0.5 text-[10px] text-[#1F9D8B]">
                Post-Install
              </span>
            </div>

            <p className="text-sm leading-relaxed text-[#94A3B8]">
              Run{" "}
              <code className="font-mono-code text-[#F2F1EE]">/aegis-setup</code>{" "}
              inside any repository to configure issue tracking, triage labels,
              and domain doc conventions. Run the strict validator in the AEGIS
              repo to confirm skills, subagents, links, and tool names pass all
              checks.
            </p>

            <div className="flex flex-col gap-3">
              <div className="border border-[#3B4656] bg-[#121316]">
                <div className="flex items-center justify-between gap-3 border-b border-[#3B4656] px-4 py-2">
                  <span className="hud-label text-[10px] text-[#94A3B8]">
                    1 · Configure target project
                  </span>
                  <CopyButton
                    label="Copy"
                    ariaLabel="Copy setup command"
                    copied={copiedKey === "setup"}
                    failed={fallbackKey === "setup"}
                    onClick={() =>
                      copy(SETUP_COMMAND, "setup", setupRef.current)
                    }
                  />
                </div>
                <pre className="font-mono-code overflow-x-auto px-4 py-2.5 text-xs text-[#F2F1EE] sm:text-sm">
                  <code ref={setupRef}>{SETUP_COMMAND}</code>
                </pre>
              </div>

              <div className="border border-[#3B4656] bg-[#121316]">
                <div className="flex items-center justify-between gap-3 border-b border-[#3B4656] px-4 py-2">
                  <span className="hud-label text-[10px] text-[#94A3B8]">
                    2 · Validate repository integrity
                  </span>
                  <CopyButton
                    label="Copy"
                    ariaLabel="Copy validation command"
                    copied={copiedKey === "validate"}
                    failed={fallbackKey === "validate"}
                    onClick={() =>
                      copy(VALIDATE_COMMAND, "validate", validateRef.current)
                    }
                  />
                </div>
                <pre className="font-mono-code overflow-x-auto px-4 py-2.5 text-xs text-[#F2F1EE] sm:text-sm">
                  <code ref={validateRef}>{VALIDATE_COMMAND}</code>
                </pre>
              </div>
            </div>

            <div className="mt-auto flex flex-wrap gap-5 pt-2">
              <Link
                to="/guide"
                className="hud-label text-[#D4A037] hover:underline"
              >
                Open Beginner Guide
              </Link>
              <Link
                to="/workflows"
                className="hud-label text-[#94A3B8] hover:text-[#F2F1EE]"
              >
                Explore Workflows &amp; Lanes
              </Link>
            </div>
          </div>
        </div>
        </div>
      </section>
    </>
  );
}

export function InstallPage() {
  return (
    <WorkbenchShell sections={INSTALL_SECTIONS}>
      <InstallContent />
    </WorkbenchShell>
  );
}
