import rawCatalog from "../generated/catalog.json";
import rawLanes from "../data/lanes.json";

export interface CatalogTotals {
  skillCount: number;
  subagentCount: number;
  indexTokenTotal: number;
  fullBodyTokenTotal: number;
  referenceContextWindow: number;
}

export interface SkillEntry {
  id: string;
  name: string;
  description: string;
  command: string;
  indexTokens: number;
  fullTokens: number;
  category: string;
  subagents: string[];
}

export interface SubagentEntry {
  id: string;
  name: string;
  roleSummary: string;
  tools: string[];
  permissionTier: "read-only" | "write-capable";
  reportOnlyWriter: boolean;
  boundSkills: string[];
  mascotAsset: string;
}

export interface CatalogData {
  totals: CatalogTotals;
  skills: SkillEntry[];
  subagents: SubagentEntry[];
}

export interface LaneStage {
  id: string;
  title: string;
  purpose: string;
  inputs: string[];
  artifacts: string[];
  assignedSubagent: string | null;
  skills: string[];
  exitCriterion: string;
  goldfishGate: boolean;
}

export interface AdaptiveLane {
  id: string;
  name: string;
  scope: string;
  typicalEffort: string;
  whenToUse: string;
  whenToAvoid: string;
  stages: LaneStage[];
}

export const catalog: CatalogData = rawCatalog as CatalogData;

function normalizeLanes(input: unknown): AdaptiveLane[] {
  if (Array.isArray(input)) {
    return input as AdaptiveLane[];
  }
  if (input && typeof input === "object" && "lanes" in input) {
    return (input as { lanes: AdaptiveLane[] }).lanes;
  }
  return [];
}

export const lanes: AdaptiveLane[] = normalizeLanes(rawLanes);

export function assetUrl(pathOrFilename: string): string {
  const filename = pathOrFilename.split("/").pop() || pathOrFilename;
  const base = import.meta.env.BASE_URL || "/";
  return `${base.endsWith("/") ? base : `${base}/`}mascots/${filename}`;
}

export const AGENT_METADATA: Record<
  string,
  { accent: string; useFor: string; avoid: string; floatClass: string; delay: string }
> = {
  "triage-agent": {
    accent: "#1F9D8B",
    useFor: "Issue evaluation, reproduction, labels, and agent briefs",
    avoid: "Editing production source files directly",
    floatClass: "agent-float-a",
    delay: "0s",
  },
  architect: {
    accent: "#D4A037",
    useFor: "Grilling, domain modeling, specs, ADRs, and ticket DAGs",
    avoid: "Direct feature code implementation",
    floatClass: "agent-float-b",
    delay: "-1.6s",
  },
  researcher: {
    accent: "#60A5FA",
    useFor: "Read-only codebase surveys and primary-source doc lookups",
    avoid: "Writing code or modifying repository state",
    floatClass: "agent-float-c",
    delay: "-3.1s",
  },
  implementer: {
    accent: "#D4A037",
    useFor: "Scoped TDD feature construction and PR formatting",
    avoid: "Unscoped architectural overhauls without a spec",
    floatClass: "agent-float-a",
    delay: "-2.3s",
  },
  debugger: {
    accent: "#E06C75",
    useFor: "Scientific 6-phase root-cause isolation and regression proofs",
    avoid: "Speculative patching without reproduction",
    floatClass: "agent-float-b",
    delay: "-4.2s",
  },
  reviewer: {
    accent: "#1F9D8B",
    useFor: "Zero-context Goldfish Gate audits, two-axis and drift reviews",
    avoid: "Editing production source code outside review reports",
    floatClass: "agent-float-c",
    delay: "-0.9s",
  },
};

export function getAgentById(id: string): SubagentEntry | undefined {
  return catalog.subagents.find((a) => a.id === id);
}
