#!/usr/bin/env python3
"""
Build-Time Website Catalog Generator for the AEGIS Showcase Site.

Reads canonical Skill (`.agents/skills/*/SKILL.md`) and Subagent
(`.agents/agents/*/agent.md`) definitions, validates frontmatter and tool
boundaries fail-closed, cross-validates `website/src/data/lanes.json`, and
emits a deterministic JSON artifact at `website/src/generated/catalog.json`.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

_SCRIPTS_DIR = Path(__file__).resolve().parent
if str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))

from validate_skills import estimate_token_count, extract_frontmatter  # noqa: E402

REFERENCE_CONTEXT_WINDOW = 128000
DEFAULT_LANES_REL_PATH = Path("website") / "src" / "data" / "lanes.json"
DEFAULT_OUTPUT_REL_PATH = Path("website") / "src" / "generated" / "catalog.json"

READ_ONLY_TOOLS = frozenset({"read_file", "search_web", "run_command"})
WRITE_TOOLS = frozenset({"write_file", "edit_file"})
ORCHESTRATION_TOOLS = frozenset({"invoke_subagent"})
KNOWN_TOOLS = READ_ONLY_TOOLS | WRITE_TOOLS | ORCHESTRATION_TOOLS

SKILL_REF_RE = re.compile(r"^skills/([^/\s]+)$")

SKILL_CATEGORIES: Dict[str, str] = {
    # Intake & Routing
    "aegis-router": "Intake & Routing",
    "triage": "Intake & Routing",
    "wizard": "Intake & Routing",
    "research": "Intake & Routing",
    # Design & Specs
    "grilling": "Design & Specs",
    "grill-with-docs": "Design & Specs",
    "domain-modeling": "Design & Specs",
    "codebase-design": "Design & Specs",
    "prototype": "Design & Specs",
    "wayfinder": "Design & Specs",
    "to-spec": "Design & Specs",
    "to-tickets": "Design & Specs",
    "improve-codebase-architecture": "Design & Specs",
    # Build & Debug
    "tdd": "Build & Debug",
    "implement": "Build & Debug",
    "implement-spec": "Build & Debug",
    "diagnosing-bugs": "Build & Debug",
    "pr": "Build & Debug",
    # Review & Quality
    "code-review": "Review & Quality",
    "security-audit": "Review & Quality",
    "spec-review": "Review & Quality",
    "drift-audit": "Review & Quality",
    "pr-teacher": "Review & Quality",
    # Meta & Docs
    "aegis-setup": "Meta & Docs",
    "handoff": "Meta & Docs",
    "retro": "Meta & Docs",
    "writing-for-agents": "Meta & Docs",
}
DEFAULT_CATEGORY = "General"

MASCOT_ASSETS: Dict[str, str] = {
    "triage-agent": "AEGIS_triage.png",
    "architect": "AEGIS_architect.png",
    "researcher": "AEGIS_researcher.png",
    "implementer": "AEGIS_implementer.png",
    "debugger": "AEGIS_debugger.png",
    "reviewer": "AEGIS_guard.png",
}
DEFAULT_MASCOT_ASSET = "AEGIS.png"


class CatalogError(ValueError):
    """Raised when Skill, Subagent, or lane definitions fail catalog validation."""


def _display_path(file_path: Path, root_dir: Path) -> str:
    try:
        return str(file_path.resolve().relative_to(root_dir.resolve()))
    except ValueError:
        return str(file_path)


def _read_frontmatter(file_path: Path, root_dir: Path) -> Tuple[Dict[str, Any], str]:
    rel = _display_path(file_path, root_dir)
    try:
        content = file_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise CatalogError(f"{rel}: failed to read file ({exc}).") from exc

    fm, raw_fm, body_or_err = extract_frontmatter(content)
    if fm is None:
        if raw_fm is None:
            raise CatalogError(f"{rel}: missing YAML frontmatter block.")
        detail = f": {body_or_err}" if body_or_err else ""
        raise CatalogError(f"{rel}: invalid YAML frontmatter{detail}")
    return fm, content


def _require_non_empty_str(fm: Dict[str, Any], field: str, rel: str) -> str:
    value = fm.get(field)
    if not isinstance(value, str) or not value.strip():
        raise CatalogError(f"{rel}: field '{field}' must be a non-empty string.")
    return value.strip()


def _parse_skills(root_dir: Path) -> Dict[str, Dict[str, Any]]:
    skills_dir = root_dir / ".agents" / "skills"
    skills: Dict[str, Dict[str, Any]] = {}
    if not skills_dir.exists():
        return skills

    for skill_file in sorted(skills_dir.glob("*/SKILL.md")):
        rel = _display_path(skill_file, root_dir)
        fm, content = _read_frontmatter(skill_file, root_dir)
        skill_id = _require_non_empty_str(fm, "name", rel)
        description = _require_non_empty_str(fm, "description", rel)

        if skill_id in skills:
            raise CatalogError(f"{rel}: duplicate Skill ID '{skill_id}' in field 'name'.")

        skills[skill_id] = {
            "id": skill_id,
            "name": skill_id,
            "description": description,
            "command": f"/{skill_id}",
            "indexTokens": estimate_token_count(description),
            "fullTokens": estimate_token_count(content.strip()),
            "category": SKILL_CATEGORIES.get(skill_id, DEFAULT_CATEGORY),
            "subagents": [],
        }

    return skills


def _classify_tools(tools: Sequence[str], rel: str) -> Tuple[str, bool]:
    tool_set: Set[str] = set()
    for tool_name in tools:
        if tool_name not in KNOWN_TOOLS:
            raise CatalogError(
                f"{rel}: unknown tool '{tool_name}' in field 'tools'; "
                f"allowed tools are {sorted(KNOWN_TOOLS)}."
            )
        tool_set.add(tool_name)

    has_write = "write_file" in tool_set
    has_edit = "edit_file" in tool_set
    permission_tier = "write-capable" if (has_write or has_edit) else "read-only"
    report_only_writer = has_write and not has_edit
    return permission_tier, report_only_writer


def _parse_subagents(root_dir: Path, valid_skill_ids: Set[str]) -> Dict[str, Dict[str, Any]]:
    agents_dir = root_dir / ".agents" / "agents"
    subagents: Dict[str, Dict[str, Any]] = {}
    if not agents_dir.exists():
        return subagents

    for agent_file in sorted(agents_dir.glob("*/agent.md")):
        rel = _display_path(agent_file, root_dir)
        fm, _ = _read_frontmatter(agent_file, root_dir)
        agent_id = _require_non_empty_str(fm, "name", rel)
        description = _require_non_empty_str(fm, "description", rel)

        if agent_id in subagents:
            raise CatalogError(f"{rel}: duplicate Subagent ID '{agent_id}' in field 'name'.")

        raw_tools = fm.get("tools")
        if not isinstance(raw_tools, list) or len(raw_tools) == 0:
            raise CatalogError(f"{rel}: field 'tools' must be a non-empty YAML list of strings.")
        tools: List[str] = []
        seen_tools: Set[str] = set()
        for item in raw_tools:
            if not isinstance(item, str) or not item.strip():
                raise CatalogError(f"{rel}: every entry in field 'tools' must be a non-empty string.")
            tool_name = item.strip()
            if tool_name not in seen_tools:
                tools.append(tool_name)
                seen_tools.add(tool_name)

        permission_tier, report_only_writer = _classify_tools(tools, rel)

        raw_skills = fm.get("skills")
        if not isinstance(raw_skills, list):
            raise CatalogError(f"{rel}: field 'skills' must be a YAML list of 'skills/<id>' strings.")
        bound_skills: Set[str] = set()
        for ref in raw_skills:
            if not isinstance(ref, str):
                raise CatalogError(f"{rel}: every entry in field 'skills' must be a string formatted as 'skills/<id>'.")
            match = SKILL_REF_RE.match(ref.strip())
            if not match:
                raise CatalogError(
                    f"{rel}: invalid skill reference '{ref}' in field 'skills'; expected 'skills/<id>'."
                )
            skill_id = match.group(1)
            if skill_id not in valid_skill_ids:
                raise CatalogError(
                    f"{rel}: dangling skill reference '{ref}' in field 'skills'; "
                    f"skill '{skill_id}' does not exist."
                )
            bound_skills.add(skill_id)

        subagents[agent_id] = {
            "id": agent_id,
            "name": agent_id,
            "roleSummary": description,
            "tools": tools,
            "permissionTier": permission_tier,
            "reportOnlyWriter": report_only_writer,
            "boundSkills": sorted(bound_skills),
            "mascotAsset": MASCOT_ASSETS.get(agent_id, DEFAULT_MASCOT_ASSET),
        }

    return subagents


def _validate_lanes(
    lanes_path: Path,
    root_dir: Path,
    valid_skill_ids: Set[str],
    valid_subagent_ids: Set[str],
) -> None:
    rel = _display_path(lanes_path, root_dir)
    if not lanes_path.exists():
        raise CatalogError(f"{rel}: lanes file does not exist.")
    try:
        lanes = json.loads(lanes_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise CatalogError(f"{rel}: failed to parse lanes JSON ({exc}).") from exc

    if not isinstance(lanes, list):
        raise CatalogError(f"{rel}: lanes JSON root must be a list of lane objects.")

    seen_lane_ids: Set[str] = set()
    for lane in lanes:
        if not isinstance(lane, dict):
            raise CatalogError(f"{rel}: each lane entry must be an object.")
        lane_id = lane.get("id")
        if not isinstance(lane_id, str) or not lane_id.strip():
            raise CatalogError(f"{rel}: lane missing non-empty string field 'id'.")
        if lane_id in seen_lane_ids:
            raise CatalogError(f"{rel}: duplicate lane ID '{lane_id}'.")
        seen_lane_ids.add(lane_id)

        stages = lane.get("stages")
        if not isinstance(stages, list):
            raise CatalogError(f"{rel} (lane '{lane_id}'): field 'stages' must be a list.")

        seen_stage_ids: Set[str] = set()
        for stage in stages:
            if not isinstance(stage, dict):
                raise CatalogError(f"{rel} (lane '{lane_id}'): each stage must be an object.")
            stage_id = stage.get("id")
            if not isinstance(stage_id, str) or not stage_id.strip():
                raise CatalogError(f"{rel} (lane '{lane_id}'): stage missing non-empty string field 'id'.")
            if stage_id in seen_stage_ids:
                raise CatalogError(f"{rel} (lane '{lane_id}'): duplicate stage ID '{stage_id}'.")
            seen_stage_ids.add(stage_id)

            assigned = stage.get("assignedSubagent")
            if assigned is not None:
                if not isinstance(assigned, str) or assigned not in valid_subagent_ids:
                    raise CatalogError(
                        f"{rel} (lane '{lane_id}', stage '{stage_id}'): "
                        f"unknown assignedSubagent '{assigned}'."
                    )

            stage_skills = stage.get("skills")
            if not isinstance(stage_skills, list):
                raise CatalogError(
                    f"{rel} (lane '{lane_id}', stage '{stage_id}'): field 'skills' must be a list."
                )
            for skill_id in stage_skills:
                if not isinstance(skill_id, str) or skill_id not in valid_skill_ids:
                    raise CatalogError(
                        f"{rel} (lane '{lane_id}', stage '{stage_id}'): "
                        f"unknown skill '{skill_id}'."
                    )


def generate_catalog(root_dir: Path, lanes_path: Optional[Path] = None) -> Dict[str, Any]:
    """
    Build and validate the deterministic showcase site catalog dictionary.

    If `lanes_path` is provided, it must exist and pass cross-validation.
    If `lanes_path` is omitted, `<root_dir>/website/src/data/lanes.json` is
    cross-validated when present.
    """
    root_dir = Path(root_dir)
    skills = _parse_skills(root_dir)
    subagents = _parse_subagents(root_dir, set(skills.keys()))

    # Reverse-map owning subagents onto each skill deterministically
    for agent_id in sorted(subagents.keys()):
        for skill_id in subagents[agent_id]["boundSkills"]:
            skills[skill_id]["subagents"].append(agent_id)

    resolved_lanes = Path(lanes_path) if lanes_path is not None else (root_dir / DEFAULT_LANES_REL_PATH)
    if lanes_path is not None or resolved_lanes.exists():
        _validate_lanes(resolved_lanes, root_dir, set(skills.keys()), set(subagents.keys()))

    skills_list = [skills[skill_id] for skill_id in sorted(skills.keys())]
    subagents_list = [subagents[agent_id] for agent_id in sorted(subagents.keys())]

    return {
        "totals": {
            "skillCount": len(skills_list),
            "subagentCount": len(subagents_list),
            "indexTokenTotal": sum(s["indexTokens"] for s in skills_list),
            "fullBodyTokenTotal": sum(s["fullTokens"] for s in skills_list),
            "referenceContextWindow": REFERENCE_CONTEXT_WINDOW,
        },
        "skills": skills_list,
        "subagents": subagents_list,
    }


def write_catalog(
    root_dir: Path,
    output_path: Optional[Path] = None,
    lanes_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """Generate and write the catalog JSON artifact deterministically."""
    root_dir = Path(root_dir)
    target = Path(output_path) if output_path is not None else (root_dir / DEFAULT_OUTPUT_REL_PATH)
    catalog = generate_catalog(root_dir, lanes_path=lanes_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return catalog


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Generate deterministic website catalog JSON from .agents/ definitions."
    )
    parser.add_argument("--root", type=Path, default=Path("."), help="Repository root directory")
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Output JSON path (default: <root>/website/src/generated/catalog.json)",
    )
    parser.add_argument(
        "--lanes",
        type=Path,
        default=None,
        help="Curated lanes.json path for cross-validation (default: <root>/website/src/data/lanes.json)",
    )
    args = parser.parse_args(argv)

    root_dir = args.root.resolve()
    lanes_path = args.lanes.resolve() if args.lanes is not None else (root_dir / DEFAULT_LANES_REL_PATH)
    output_path = args.output.resolve() if args.output is not None else (root_dir / DEFAULT_OUTPUT_REL_PATH)

    try:
        catalog = write_catalog(root_dir, output_path=output_path, lanes_path=lanes_path)
    except CatalogError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    totals = catalog["totals"]
    rel_out = _display_path(output_path, root_dir)
    print(
        f"Generated {rel_out}: "
        f"{totals['skillCount']} skills, {totals['subagentCount']} subagents, "
        f"{totals['indexTokenTotal']} index tokens, {totals['fullBodyTokenTotal']} full tokens."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
