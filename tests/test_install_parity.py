import re
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
README_PATH = REPO_ROOT / "README.md"
INSTALL_PAGE_PATH = REPO_ROOT / "website" / "src" / "pages" / "InstallPage.tsx"

FORBIDDEN_TERMS = ("aegis-harness", "harness.json", "telegram-bridge")


def extract_quick_start_blocks(readme_text: str) -> dict[str, str]:
    """Extract the exact Quick Start prompts and shell commands from README.md."""
    section_match = re.search(
        r"^## Quick Start\b(.*?)(?=^## |\Z)",
        readme_text,
        flags=re.MULTILINE | re.DOTALL,
    )
    if not section_match:
        raise AssertionError("README.md is missing '## Quick Start' section")
    quick_start = section_match.group(1)

    global_match = re.search(
        r"^### 1\. Global Machine Installation\b(.*?)(?=^### |\Z)",
        quick_start,
        flags=re.MULTILINE | re.DOTALL,
    )
    local_match = re.search(
        r"^### 2\. Per-Project Installation\b(.*?)(?=^### |\Z)",
        quick_start,
        flags=re.MULTILINE | re.DOTALL,
    )
    egm_match = re.search(
        r"^### 3\. Optional: Install Google EGM Plugin\b(.*?)(?=^### |\Z)",
        quick_start,
        flags=re.MULTILINE | re.DOTALL,
    )

    if not (global_match and local_match and egm_match):
        raise AssertionError(
            "README.md '## Quick Start' is missing expected subsections 1, 2, or 3"
        )

    def fenced_block(text: str, lang: str) -> str:
        match = re.search(
            rf"```{lang}\n(.*?)\n```",
            text,
            flags=re.DOTALL,
        )
        if not match:
            raise AssertionError(f"Missing ```{lang} fenced block in section:\n{text}")
        return match.group(1).strip()

    return {
        "global_prompt": fenced_block(global_match.group(1), "text"),
        "global_shell": fenced_block(global_match.group(1), "bash"),
        "local_prompt": fenced_block(local_match.group(1), "text"),
        "local_shell": fenced_block(local_match.group(1), "bash"),
        "egm_shell": fenced_block(egm_match.group(1), "bash"),
    }


class TestInstallParity(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.readme_text = README_PATH.read_text(encoding="utf-8")
        cls.install_page_text = INSTALL_PAGE_PATH.read_text(encoding="utf-8")
        cls.blocks = extract_quick_start_blocks(cls.readme_text)

    def test_global_agent_prompt_matches_readme(self) -> None:
        self.assertIn(
            self.blocks["global_prompt"],
            self.install_page_text,
            "InstallPage.tsx global agent prompt must match README.md verbatim",
        )

    def test_global_shell_commands_match_readme(self) -> None:
        self.assertIn(
            self.blocks["global_shell"],
            self.install_page_text,
            "InstallPage.tsx global shell commands must match README.md verbatim",
        )

    def test_local_agent_prompt_matches_readme(self) -> None:
        self.assertIn(
            self.blocks["local_prompt"],
            self.install_page_text,
            "InstallPage.tsx local agent prompt must match README.md verbatim",
        )

    def test_local_shell_commands_match_readme(self) -> None:
        self.assertIn(
            self.blocks["local_shell"],
            self.install_page_text,
            "InstallPage.tsx local shell commands must match README.md verbatim",
        )

    def test_egm_command_matches_readme(self) -> None:
        self.assertIn(
            self.blocks["egm_shell"],
            self.install_page_text,
            "InstallPage.tsx EGM install command must match README.md verbatim",
        )

    def test_verification_commands_present(self) -> None:
        self.assertIn("/aegis-setup", self.install_page_text)
        self.assertIn("python3 scripts/validate_skills.py --strict", self.install_page_text)

    def test_no_unmerged_pr_references(self) -> None:
        lowered = self.install_page_text.lower()
        for term in FORBIDDEN_TERMS:
            self.assertNotIn(
                term,
                lowered,
                f"InstallPage.tsx must not reference unmerged PR feature '{term}'",
            )


if __name__ == "__main__":
    unittest.main()
