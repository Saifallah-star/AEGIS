import subprocess
import unittest
from pathlib import Path
import tempfile
import shutil
import sys

# Add scripts directory to sys.path
sys.path.insert(0, str(Path(__file__).parent.parent / "scripts"))

from aegis_harness.config import load_config
from aegis_harness.models import ESCALATION_REASONS
from validate_skills import (
    validate_skill_file,
    validate_agent_file,
    validate_repository,
    check_relative_links,
    check_internal_anchors,
    check_deprecated_skill_refs,
    Issue,
    Severity,
    estimate_token_count,
)

REPO_ROOT = Path(__file__).resolve().parent.parent

class TestValidateSkills(unittest.TestCase):
    def setUp(self):
        self.test_dir = tempfile.mkdtemp()
        self.root_path = Path(self.test_dir)

    def tearDown(self):
        shutil.rmtree(self.test_dir)

    def test_estimate_token_count(self):
        text = "word " * 10
        # 10 words, approx 13-15 tokens
        tokens = estimate_token_count(text)
        self.assertGreater(tokens, 0)
        self.assertLessEqual(tokens, 20)

    def test_validate_valid_skill(self):
        skill_dir = self.root_path / ".agents" / "skills" / "test-skill"
        skill_dir.mkdir(parents=True)
        skill_file = skill_dir / "SKILL.md"
        skill_file.write_text(
            "---\n"
            "name: test-skill\n"
            "description: Validates testing operations.\n"
            "---\n\n"
            "# Test Skill\n"
            "Some content here.\n"
        )
        issues, stats = validate_skill_file(skill_file, self.root_path)
        errors = [i for i in issues if i.severity == Severity.ERROR]
        self.assertEqual(len(errors), 0)
        self.assertEqual(stats["name"], "test-skill")

    def test_validate_skill_missing_frontmatter(self):
        skill_dir = self.root_path / ".agents" / "skills" / "bad-skill"
        skill_dir.mkdir(parents=True)
        skill_file = skill_dir / "SKILL.md"
        skill_file.write_text("# Bad Skill\nNo frontmatter at all.\n")

        issues, stats = validate_skill_file(skill_file, self.root_path)
        errors = [i for i in issues if i.severity == Severity.ERROR]
        self.assertTrue(any("frontmatter" in e.message.lower() for e in errors))
        # Ensure remediation guide is present on error
        self.assertTrue(any(e.guidance is not None for e in errors))

    def test_validate_skill_deprecated_syntax(self):
        skill_dir = self.root_path / ".agents" / "skills" / "vendor-skill"
        skill_dir.mkdir(parents=True)
        skill_file = skill_dir / "SKILL.md"
        skill_file.write_text(
            "---\n"
            "name: vendor-skill\n"
            "description: Uses vendor tags.\n"
            "---\n\n"
            "Here is some vendor syntax: <thinking>internal thought</thinking>\n"
        )
        issues, _ = validate_skill_file(skill_file, self.root_path)
        warnings = [i for i in issues if i.severity == Severity.WARNING]
        self.assertTrue(any("vendor" in w.message.lower() or "thinking" in w.message.lower() for w in warnings))

    def test_validate_broken_relative_links(self):
        skill_dir = self.root_path / ".agents" / "skills" / "link-skill"
        skill_dir.mkdir(parents=True)
        skill_file = skill_dir / "SKILL.md"
        skill_file.write_text(
            "---\n"
            "name: link-skill\n"
            "description: Checks links.\n"
            "---\n\n"
            "Read [missing.md](missing.md) and [http link](https://google.com).\n"
        )
        issues, _ = validate_skill_file(skill_file, self.root_path)
        errors = [i for i in issues if i.severity == Severity.ERROR]
        self.assertTrue(any("missing.md" in e.message for e in errors))

    def test_validate_valid_agent(self):
        agent_dir = self.root_path / ".agents" / "agents" / "test-agent"
        agent_dir.mkdir(parents=True)
        agent_file = agent_dir / "agent.md"
        agent_file.write_text(
            "---\n"
            "name: test-agent\n"
            "description: Test agent description.\n"
            "tools:\n"
            "  - read_file\n"
            "subagent: true\n"
            "model: inherit\n"
            "---\n\n"
            "# Role\nTest agent role.\n"
        )
        issues, stats = validate_agent_file(agent_file, self.root_path)
        errors = [i for i in issues if i.severity == Severity.ERROR]
        self.assertEqual(len(errors), 0)
        self.assertEqual(stats["name"], "test-agent")

    def test_validate_agent_missing_fields(self):
        agent_dir = self.root_path / ".agents" / "agents" / "incomplete-agent"
        agent_dir.mkdir(parents=True)
        agent_file = agent_dir / "agent.md"
        agent_file.write_text(
            "---\n"
            "name: incomplete-agent\n"
            "---\n\n"
            "# Role\nMissing description, tools, subagent.\n"
        )
        issues, _ = validate_agent_file(agent_file, self.root_path)
        errors = [i for i in issues if i.severity == Severity.ERROR]
        self.assertTrue(len(errors) >= 2)
        # Verify developer guidance exists
        self.assertTrue(all(e.guidance for e in errors))

    def test_validate_agent_legacy_tool_names(self):
        agent_dir = self.root_path / ".agents" / "agents" / "legacy-agent"
        agent_dir.mkdir(parents=True)
        agent_file = agent_dir / "agent.md"
        agent_file.write_text(
            "---\n"
            "name: legacy-agent\n"
            "description: Uses legacy IDE tools.\n"
            "tools:\n"
            "  - view_file\n"
            "  - write_to_file\n"
            "subagent: true\n"
            "---\n\n"
            "# Role\nLegacy agent.\n"
        )
        issues, _ = validate_agent_file(agent_file, self.root_path)
        errors = [i for i in issues if i.severity == Severity.ERROR]
        self.assertEqual(len(errors), 2)
        self.assertTrue(any("view_file" in e.message for e in errors))
        self.assertTrue(any("write_to_file" in e.message for e in errors))

    def test_validate_broken_internal_anchor(self):
        doc = self.root_path / "doc.md"
        content = "# Section One\n\nSee [valid](#section-one) and [broken](#missing-section).\n"
        issues = check_internal_anchors(doc, content)
        self.assertEqual(len(issues), 1)
        self.assertIn("missing-section", issues[0].message)

    def test_validate_deprecated_skill_refs(self):
        doc = self.root_path / "doc.md"
        content = "Run `/setup-matt-pocock-skills` or `/ask-matt` first.\n"
        issues = check_deprecated_skill_refs(doc, content)
        self.assertEqual(len(issues), 2)

    def test_validate_orphan_skill_warning(self):
        skill_dir = self.root_path / ".agents" / "skills" / "unused-skill"
        skill_dir.mkdir(parents=True)
        (skill_dir / "SKILL.md").write_text(
            "---\n"
            "name: unused-skill\n"
            "description: An orphan skill never wired anywhere.\n"
            "---\n\n"
            "# Unused\n"
        )
        (self.root_path / "README.md").write_text("# Repo\nNo skills listed here.\n")
        issues, _ = validate_repository(self.root_path)
        warnings = [i for i in issues if i.severity == Severity.WARNING]
        self.assertTrue(any("orphan skill 'unused-skill'" in w.message.lower() for w in warnings))


class TestHarnessSkillAndDocs(unittest.TestCase):
    def test_harness_skill_valid_and_complete(self):
        skill_file = REPO_ROOT / ".agents" / "skills" / "harness" / "SKILL.md"
        self.assertTrue(skill_file.is_file(), "Missing .agents/skills/harness/SKILL.md")
        issues, stats = validate_skill_file(skill_file, REPO_ROOT)
        self.assertEqual(issues, [], f"Unexpected issues in harness SKILL.md: {issues}")
        self.assertEqual(stats["name"], "harness")
        content = skill_file.read_text(encoding="utf-8")
        for token in (
            "command -v aegis-harness",
            "./scripts/aegis-harness",
            "watch --detach",
            "run",
            "--ticket",
            "status",
            "stop",
            "--force",
        ):
            self.assertIn(token, content, f"Missing expected directive {token!r} in harness SKILL.md")
        self.assertIn("mode", content.lower())

    def test_aegis_setup_harness_template_loads_as_valid_config(self):
        template = REPO_ROOT / ".agents" / "skills" / "aegis-setup" / "harness.json"
        self.assertTrue(template.is_file())
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_root = Path(tmpdir)
            (tmp_root / ".aegis").mkdir()
            (tmp_root / ".aegis" / "harness.json").write_text(
                template.read_text(encoding="utf-8"),
                encoding="utf-8",
            )
            cfg = load_config(tmp_root)
            self.assertEqual(cfg.provider, "github")
            self.assertEqual(cfg.base_branch, "main")
            self.assertFalse(cfg.allow_network_in_execute)

    def test_gitignore_tracks_only_harness_json(self):
        gitignore_lines = [
            line.strip()
            for line in (REPO_ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
        ]
        self.assertIn(".aegis/*", gitignore_lines)
        self.assertIn("!.aegis/harness.json", gitignore_lines)
        self.assertLess(
            gitignore_lines.index(".aegis/*"),
            gitignore_lines.index("!.aegis/harness.json"),
        )

    def test_harness_doc_links_anchors_and_spec_alignment(self):
        doc_path = REPO_ROOT / "docs" / "HARNESS.md"
        content = doc_path.read_text(encoding="utf-8")
        issues = (
            check_relative_links(doc_path, content, REPO_ROOT)
            + check_internal_anchors(doc_path, content)
            + check_deprecated_skill_refs(doc_path, content)
        )
        self.assertEqual(issues, [], f"Unexpected issues in docs/HARNESS.md: {issues}")
        for required in (
            "commit_message",
            "structured_output",
            "print_timeout",
            "scripts/aegis_harness/schemas/",
            ".aegis/*",
            "!.aegis/harness.json",
            ".aegis/reflect-input/",
            ".aegis/ticket-context/",
            ".aegis/state.lock",
            ".aegis/git.lock",
        ):
            self.assertIn(required, content, f"Missing Spec #5 contract detail {required!r} in docs/HARNESS.md")
        for reason in ESCALATION_REASONS:
            self.assertIn(reason, content, f"Missing escalation reason {reason!r} in docs/HARNESS.md")

    def test_repository_validates_strictly_with_zero_issues(self):
        issues, stats = validate_repository(REPO_ROOT)
        self.assertEqual(issues, [], f"Repository validation reported issues: {issues}")
        skill_names = {s_stats["name"] for _, s_stats, _ in stats["skills_data"]}
        self.assertIn("harness", skill_names)

    def test_launcher_cli_help(self):
        launcher = REPO_ROOT / "scripts" / "aegis-harness"
        proc = subprocess.run(
            [str(launcher), "--help"],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        for subcmd in ("run", "watch", "stop", "status"):
            self.assertIn(subcmd, proc.stdout)


if __name__ == "__main__":
    unittest.main()
