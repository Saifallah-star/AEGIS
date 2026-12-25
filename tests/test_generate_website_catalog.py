import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).parent.parent / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from generate_website_catalog import (  # noqa: E402
    CatalogError,
    generate_catalog,
    write_catalog,
)
from validate_skills import estimate_token_count  # noqa: E402

REPO_ROOT = Path(__file__).parent.parent


def write_skill(root: Path, skill_id: str, frontmatter: str, body: str = "# Skill\nBody text.\n") -> Path:
    skill_dir = root / ".agents" / "skills" / skill_id
    skill_dir.mkdir(parents=True, exist_ok=True)
    skill_file = skill_dir / "SKILL.md"
    skill_file.write_text(f"{frontmatter}\n{body}", encoding="utf-8")
    return skill_file


def write_agent(root: Path, agent_id: str, frontmatter: str, body: str = "# Role\nAgent body.\n") -> Path:
    agent_dir = root / ".agents" / "agents" / agent_id
    agent_dir.mkdir(parents=True, exist_ok=True)
    agent_file = agent_dir / "agent.md"
    agent_file.write_text(f"{frontmatter}\n{body}", encoding="utf-8")
    return agent_file


def write_lanes(root: Path, lanes: list) -> Path:
    lanes_file = root / "website" / "src" / "data" / "lanes.json"
    lanes_file.parent.mkdir(parents=True, exist_ok=True)
    lanes_file.write_text(json.dumps(lanes, indent=2), encoding="utf-8")
    return lanes_file


class TestGenerateWebsiteCatalogFixtures(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.mkdtemp()
        self.root = Path(self.tmp_dir)

    def tearDown(self):
        shutil.rmtree(self.tmp_dir)

    def _seed_minimal_repo(self):
        write_skill(
            self.root,
            "tdd",
            "---\nname: tdd\ndescription: Test driven development workflow.\n---\n",
            "# TDD\nRed green refactor.\n",
        )
        write_skill(
            self.root,
            "aegis-router",
            "---\nname: aegis-router\ndescription: Routes tasks to the right lane.\n---\n",
            "# Router\nPick a lane.\n",
        )
        write_agent(
            self.root,
            "researcher",
            "---\n"
            "name: researcher\n"
            "description: Read-only researcher.\n"
            "tools:\n"
            "  - read_file\n"
            "  - search_web\n"
            "  - run_command\n"
            "skills:\n"
            "  - skills/tdd\n"
            "---\n",
        )

    def test_generates_expected_contract_and_token_parity(self):
        self._seed_minimal_repo()
        catalog = generate_catalog(self.root)

        self.assertNotIn("bodyPreview", catalog)
        self.assertNotIn("generatedAt", catalog)
        self.assertNotIn("laneCount", catalog)

        self.assertEqual(catalog["totals"]["skillCount"], 2)
        self.assertEqual(catalog["totals"]["subagentCount"], 1)
        self.assertEqual(catalog["totals"]["referenceContextWindow"], 128000)

        tdd_text = (self.root / ".agents" / "skills" / "tdd" / "SKILL.md").read_text("utf-8")
        router_text = (self.root / ".agents" / "skills" / "aegis-router" / "SKILL.md").read_text("utf-8")
        expected_index = (
            estimate_token_count("Test driven development workflow.")
            + estimate_token_count("Routes tasks to the right lane.")
        )
        expected_full = estimate_token_count(tdd_text.strip()) + estimate_token_count(router_text.strip())
        self.assertEqual(catalog["totals"]["indexTokenTotal"], expected_index)
        self.assertEqual(catalog["totals"]["fullBodyTokenTotal"], expected_full)

        skills_by_id = {s["id"]: s for s in catalog["skills"]}
        self.assertEqual(skills_by_id["tdd"]["command"], "/tdd")
        self.assertEqual(skills_by_id["tdd"]["category"], "Build & Debug")
        self.assertEqual(skills_by_id["tdd"]["subagents"], ["researcher"])
        self.assertEqual(skills_by_id["aegis-router"]["subagents"], [])
        self.assertEqual(skills_by_id["aegis-router"]["category"], "Intake & Routing")
        for skill in catalog["skills"]:
            self.assertNotIn("bodyPreview", skill)

        agent = catalog["subagents"][0]
        self.assertEqual(agent["id"], "researcher")
        self.assertEqual(agent["permissionTier"], "read-only")
        self.assertFalse(agent["reportOnlyWriter"])
        self.assertEqual(agent["boundSkills"], ["tdd"])
        self.assertEqual(agent["mascotAsset"], "AEGIS_researcher.png")

    def test_unknown_skill_gets_general_category_and_unknown_agent_gets_fallback_mascot(self):
        write_skill(
            self.root,
            "future-skill",
            "---\nname: future-skill\ndescription: A brand new future skill.\n---\n",
        )
        write_agent(
            self.root,
            "future-agent",
            "---\n"
            "name: future-agent\n"
            "description: Orchestration-only future agent.\n"
            "tools:\n"
            "  - read_file\n"
            "  - invoke_subagent\n"
            "skills:\n"
            "  - skills/future-skill\n"
            "---\n",
        )
        catalog = generate_catalog(self.root)
        self.assertEqual(catalog["skills"][0]["category"], "General")
        self.assertEqual(catalog["subagents"][0]["mascotAsset"], "AEGIS.png")
        self.assertEqual(catalog["subagents"][0]["permissionTier"], "read-only")
        self.assertFalse(catalog["subagents"][0]["reportOnlyWriter"])

    def test_report_only_writer_and_write_capable_classification(self):
        write_skill(
            self.root,
            "code-review",
            "---\nname: code-review\ndescription: Reviews code diffs.\n---\n",
        )
        write_agent(
            self.root,
            "reviewer",
            "---\n"
            "name: reviewer\n"
            "description: Report-only reviewer.\n"
            "tools:\n"
            "  - read_file\n"
            "  - write_file\n"
            "  - run_command\n"
            "  - invoke_subagent\n"
            "skills:\n"
            "  - skills/code-review\n"
            "---\n",
        )
        write_agent(
            self.root,
            "implementer",
            "---\n"
            "name: implementer\n"
            "description: Full writer.\n"
            "tools:\n"
            "  - read_file\n"
            "  - write_file\n"
            "  - edit_file\n"
            "skills:\n"
            "  - skills/code-review\n"
            "---\n",
        )
        catalog = generate_catalog(self.root)
        agents = {a["id"]: a for a in catalog["subagents"]}
        self.assertEqual(agents["reviewer"]["permissionTier"], "write-capable")
        self.assertTrue(agents["reviewer"]["reportOnlyWriter"])
        self.assertEqual(agents["reviewer"]["mascotAsset"], "AEGIS_guard.png")
        self.assertEqual(agents["implementer"]["permissionTier"], "write-capable")
        self.assertFalse(agents["implementer"]["reportOnlyWriter"])

    def test_edit_file_only_is_write_capable_and_not_report_only_writer(self):
        write_agent(
            self.root,
            "editor",
            "---\n"
            "name: editor\n"
            "description: Edit-only writer.\n"
            "tools:\n"
            "  - edit_file\n"
            "skills: []\n"
            "---\n",
        )
        catalog = generate_catalog(self.root)
        agent = catalog["subagents"][0]
        self.assertEqual(agent["permissionTier"], "write-capable")
        self.assertFalse(agent["reportOnlyWriter"])

    def test_rejects_malformed_yaml_in_skill(self):
        write_skill(self.root, "broken", "---\nname: broken\ndescription: [unclosed\n---\n")
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root)
        self.assertIn("broken", str(ctx.exception))

    def test_rejects_missing_frontmatter_in_skill(self):
        write_skill(self.root, "nofm", "# No frontmatter at all\n")
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root)
        self.assertIn("nofm", str(ctx.exception))

    def test_rejects_missing_skill_description(self):
        write_skill(self.root, "nodesc", "---\nname: nodesc\n---\n")
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root)
        self.assertIn("description", str(ctx.exception))

    def test_rejects_missing_agent_required_fields(self):
        for missing_field, fm in [
            ("name", "---\ndescription: x\ntools: [read_file]\nskills: []\n---\n"),
            ("description", "---\nname: a\ntools: [read_file]\nskills: []\n---\n"),
            ("tools", "---\nname: a\ndescription: x\nskills: []\n---\n"),
            ("skills", "---\nname: a\ndescription: x\ntools: [read_file]\n---\n"),
        ]:
            with self.subTest(missing_field=missing_field):
                tmp = Path(tempfile.mkdtemp())
                try:
                    write_agent(tmp, "a", fm)
                    with self.assertRaises(CatalogError) as ctx:
                        generate_catalog(tmp)
                    self.assertIn(missing_field, str(ctx.exception))
                finally:
                    shutil.rmtree(tmp)

    def test_rejects_empty_tools_list(self):
        write_agent(
            self.root,
            "notools",
            "---\nname: notools\ndescription: Empty tools.\ntools: []\nskills: []\n---\n",
        )
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root)
        self.assertIn("tools", str(ctx.exception))

    def test_rejects_unknown_tool_fail_closed(self):
        write_agent(
            self.root,
            "badtool",
            "---\nname: badtool\ndescription: Unknown tool.\ntools:\n  - read_file\n  - delete_database\nskills: []\n---\n",
        )
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root)
        self.assertIn("delete_database", str(ctx.exception))

    def test_rejects_duplicate_skill_ids(self):
        write_skill(self.root, "one", "---\nname: dup-skill\ndescription: First copy.\n---\n")
        write_skill(self.root, "two", "---\nname: dup-skill\ndescription: Second copy.\n---\n")
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root)
        self.assertIn("dup-skill", str(ctx.exception))

    def test_rejects_duplicate_subagent_ids(self):
        write_agent(self.root, "a1", "---\nname: dup-agent\ndescription: First.\ntools: [read_file]\nskills: []\n---\n")
        write_agent(self.root, "a2", "---\nname: dup-agent\ndescription: Second.\ntools: [read_file]\nskills: []\n---\n")
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root)
        self.assertIn("dup-agent", str(ctx.exception))

    def test_rejects_dangling_skill_reference(self):
        write_agent(
            self.root,
            "dangler",
            "---\nname: dangler\ndescription: Bad skill ref.\ntools: [read_file]\nskills:\n  - skills/nonexistent\n---\n",
        )
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root)
        self.assertIn("nonexistent", str(ctx.exception))

    def test_rejects_badly_formatted_skill_reference(self):
        write_skill(self.root, "tdd", "---\nname: tdd\ndescription: Valid skill.\n---\n")
        write_agent(
            self.root,
            "badref",
            "---\nname: badref\ndescription: Missing prefix.\ntools: [read_file]\nskills:\n  - tdd\n---\n",
        )
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root)
        self.assertIn("skills/", str(ctx.exception))

    def test_rejects_stale_lane_skill_and_subagent_refs(self):
        self._seed_minimal_repo()
        lanes_file = write_lanes(
            self.root,
            [
                {
                    "id": "fast-lane",
                    "name": "Fast Lane",
                    "stages": [
                        {
                            "id": "s1",
                            "title": "Stage",
                            "assignedSubagent": "ghost-agent",
                            "skills": ["tdd"],
                        }
                    ],
                }
            ],
        )
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root, lanes_path=lanes_file)
        self.assertIn("ghost-agent", str(ctx.exception))

        write_lanes(
            self.root,
            [
                {
                    "id": "fast-lane",
                    "name": "Fast Lane",
                    "stages": [
                        {
                            "id": "s1",
                            "title": "Stage",
                            "assignedSubagent": "researcher",
                            "skills": ["ghost-skill"],
                        }
                    ],
                }
            ],
        )
        with self.assertRaises(CatalogError) as ctx:
            generate_catalog(self.root, lanes_path=lanes_file)
        self.assertIn("ghost-skill", str(ctx.exception))

    def test_deterministic_json_output(self):
        self._seed_minimal_repo()
        out1 = self.root / "out1.json"
        out2 = self.root / "out2.json"
        write_catalog(self.root, output_path=out1)
        write_catalog(self.root, output_path=out2)
        self.assertEqual(out1.read_text("utf-8"), out2.read_text("utf-8"))


class TestGenerateWebsiteCatalogRealRepo(unittest.TestCase):
    def test_real_repo_dynamic_parity_and_invariants(self):
        skill_files = sorted((REPO_ROOT / ".agents" / "skills").glob("*/SKILL.md"))
        agent_files = sorted((REPO_ROOT / ".agents" / "agents").glob("*/agent.md"))
        lanes_path = REPO_ROOT / "website" / "src" / "data" / "lanes.json"

        catalog = generate_catalog(REPO_ROOT, lanes_path=lanes_path)

        # Dynamic parity against filesystem (never hardcoded counts)
        self.assertEqual(catalog["totals"]["skillCount"], len(skill_files))
        self.assertEqual(catalog["totals"]["subagentCount"], len(agent_files))
        self.assertEqual(len(catalog["skills"]), len(skill_files))
        self.assertEqual(len(catalog["subagents"]), len(agent_files))
        self.assertEqual(catalog["totals"]["referenceContextWindow"], 128000)

        # Forbidden fields omitted
        for forbidden in ("bodyPreview", "generatedAt", "laneCount"):
            self.assertNotIn(forbidden, catalog)

        # Token sums equal per-skill sums and validate_skills.estimate_token_count
        self.assertEqual(
            catalog["totals"]["indexTokenTotal"],
            sum(s["indexTokens"] for s in catalog["skills"]),
        )
        self.assertEqual(
            catalog["totals"]["fullBodyTokenTotal"],
            sum(s["fullTokens"] for s in catalog["skills"]),
        )

        # Every mascot asset exists in docs/identity/
        identity_dir = REPO_ROOT / "docs" / "identity"
        for agent in catalog["subagents"]:
            self.assertTrue(
                (identity_dir / agent["mascotAsset"]).exists(),
                f"Missing mascot asset {agent['mascotAsset']} for {agent['id']}",
            )

        # Reviewer is report-only writer; researcher is read-only
        agents = {a["id"]: a for a in catalog["subagents"]}
        self.assertEqual(agents["researcher"]["permissionTier"], "read-only")
        self.assertFalse(agents["researcher"]["reportOnlyWriter"])
        self.assertEqual(agents["reviewer"]["permissionTier"], "write-capable")
        self.assertTrue(agents["reviewer"]["reportOnlyWriter"])

        # Unbound core skills exist with subagents: []
        skills = {s["id"]: s for s in catalog["skills"]}
        for core_skill in ("aegis-router", "aegis-setup", "grilling", "handoff", "implement", "implement-spec", "retro", "writing-for-agents"):
            self.assertEqual(skills[core_skill]["subagents"], [])

        # All real-repo skills map into one of the 5 canonical categories (none fallback to General)
        valid_categories = {
            "Intake & Routing",
            "Design & Specs",
            "Build & Debug",
            "Review & Quality",
            "Meta & Docs",
        }
        for skill in catalog["skills"]:
            self.assertIn(skill["category"], valid_categories)

        # No unmerged PR feature leaks in generated catalog or lanes.json
        serialized = json.dumps(catalog) + lanes_path.read_text("utf-8")
        for forbidden_term in ("aegis-harness", "harness.json", "telegram-bridge"):
            self.assertNotIn(forbidden_term, serialized)

    def test_lanes_json_matches_canonical_three_lanes(self):
        lanes_path = REPO_ROOT / "website" / "src" / "data" / "lanes.json"
        lanes = json.loads(lanes_path.read_text("utf-8"))
        self.assertEqual([lane["name"] for lane in lanes], ["Fast Lane", "Standard Lane", "Full AEGIS Lane"])
        required_lane_keys = {"id", "name", "scope", "typicalEffort", "whenToUse", "whenToAvoid", "stages"}
        required_stage_keys = {
            "id",
            "title",
            "purpose",
            "inputs",
            "artifacts",
            "assignedSubagent",
            "skills",
            "exitCriterion",
            "goldfishGate",
        }
        for lane in lanes:
            self.assertTrue(required_lane_keys.issubset(lane.keys()))
            self.assertGreater(len(lane["stages"]), 0)
            for stage in lane["stages"]:
                self.assertTrue(required_stage_keys.issubset(stage.keys()))
                self.assertIsInstance(stage["goldfishGate"], bool)
                self.assertIsInstance(stage["skills"], list)

    def test_cli_generates_gitignored_catalog_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_path = Path(tmp) / "catalog.json"
            result = subprocess.run(
                [sys.executable, str(SCRIPTS_DIR / "generate_website_catalog.py"), "--output", str(out_path)],
                cwd=REPO_ROOT,
                capture_output=True,
                text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue(out_path.exists())
            parsed = json.loads(out_path.read_text("utf-8"))
            self.assertIn("totals", parsed)
            self.assertIn("skills", parsed)
            self.assertIn("subagents", parsed)


if __name__ == "__main__":
    unittest.main()
