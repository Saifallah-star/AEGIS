"""End-to-end tests for the automated per-cycle Reflect stage (Ticket #9).

Exercises `ReflectRunner` through public Harness seams (`run_cli`, `run_watch`,
`recover_stale_locks`, and real subprocess `watch --detach` + `stop --force`)
against real temporary git repositories (offline and paired with local bare
`origin` remotes).
"""

from __future__ import annotations

import io
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from typing import Any, Optional, Sequence

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from aegis_harness.cli import run_cli  # noqa: E402
from aegis_harness.models import (  # noqa: E402
    CommandResult,
    EXIT_ESCALATED,
    EXIT_OK,
    LockInfo,
    REASON_ABORTED_BY_USER,
    REASON_EXECUTE_FAILED,
    REASON_HOST_COMMAND_FAILED,
    REASON_INVALID_STAGE_OUTPUT,
    REASON_RETRY_BUDGET_EXHAUSTED,
    REASON_STAGE_TIMEOUT,
    REASON_WORKTREE_CONFLICT,
    ReflectRecord,
    RunRecord,
    utc_now_iso,
)
from aegis_harness.workspace import WorkspaceManager  # noqa: E402
from tests.harness_test_helpers import (  # noqa: E402
    ScriptedCommandRunner,
    TempHarnessRepo,
    extract_prompt_from_argv,
    extract_schema_stage_from_argv,
    make_agy_success_stdout,
    make_agy_timeout_stdout,
    run_git,
)
from tests.test_harness_github import (  # noqa: E402
    CombinedCommandRunner,
    StatefulStubGh,
)


def _extract_expected_review_path(prompt: str) -> str:
    match = re.search(r"Expected Review Report Path:\s*(\S+)", prompt)
    if not match:
        raise AssertionError(f"Expected Review Report Path not found in quality prompt:\n{prompt}")
    return match.group(1)


def _make_exec_handler(
    *,
    rel_file: str = "feature.py",
    content: str = "VALUE = 42\n",
    commit_message: str = "feat: implement feature",
    conversation_id: str = "exec-conv-1",
    status: str = "completed",
    tests_passed: bool = True,
):
    def _handler(argv: Sequence[str], cwd: Optional[Path], timeout: Optional[float]) -> CommandResult:
        assert cwd is not None
        if rel_file:
            target = cwd / rel_file
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
        return CommandResult(
            returncode=0,
            stdout=make_agy_success_stdout(
                {
                    "status": status,
                    "commit_message": commit_message if status == "completed" else None,
                    "tests_command": "python3 -m unittest" if status == "completed" else None,
                    "tests_passed": tests_passed,
                    "summary": "Implemented slice." if status == "completed" else "Blocked.",
                },
                conversation_id=conversation_id,
            ),
            stderr="",
        )

    return _handler


def _make_qual_handler(
    *,
    verdict: str = "APPROVE",
    blocking_count: int = 0,
    summary: str = "Looks great.",
    conversation_id: str = "qual-conv-1",
    review_body: str = "# Review Report\n\nAll checks passed.\n",
):
    def _handler(argv: Sequence[str], cwd: Optional[Path], timeout: Optional[float]) -> CommandResult:
        assert cwd is not None
        review_rel = _extract_expected_review_path(extract_prompt_from_argv(argv))
        target = cwd / review_rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(review_body, encoding="utf-8")
        return CommandResult(
            returncode=0,
            stdout=make_agy_success_stdout(
                {
                    "verdict": verdict,
                    "review_path": review_rel,
                    "blocking_count": blocking_count,
                    "summary": summary,
                },
                conversation_id=conversation_id,
            ),
            stderr="",
        )

    return _handler


class TestReflectGitHubAndSandbox(unittest.TestCase):
    """Slice 1: GitHub Reflect with concrete edits, input staging/cleanup, authoritative diff, & --sandbox."""

    def test_github_reflect_with_concrete_edits_opens_draft_pr_and_always_sandboxes(self) -> None:
        repo = TempHarnessRepo(with_origin=True)
        self.addCleanup(repo.cleanup)

        repo.write_file("docs/designs/feature.md", "# Feature Spec\n", commit=True)
        repo.write_file("AGENTS.md", "# Project Rules\n", commit=True)
        # Enable allow_network_in_execute=True to prove Reflect STILL passes --sandbox!
        repo.write_config(
            {
                "provider": "github",
                "maintainers": ["alice"],
                "allow_network_in_execute": True,
            }
        )

        gh = StatefulStubGh()
        gh.add_issue(
            42,
            title="Implement feature",
            body="Spec: docs/designs/feature.md\nImplement feature cleanly.",
            labeled_by="alice",
        )

        observed: dict[str, Any] = {}

        def reflect_with_edit(
            argv: Sequence[str], cwd: Optional[Path], timeout: Optional[float]
        ) -> CommandResult:
            assert cwd is not None
            ws = WorkspaceManager(repo.repo_root)
            lock = ws.read_ticket_lock("ticket-42")
            pre_record = ws.read_run_record("ticket-42")
            observed["argv"] = list(argv)
            observed["cwd"] = cwd
            observed["lock_stage"] = lock.stage if lock else None
            observed["lock_reflect_branch"] = lock.reflect_branch if lock else None
            observed["lock_reflect_wt"] = lock.reflect_worktree_path if lock else None
            observed["pre_final_status"] = pre_record["final_status"] if pre_record else None
            observed["pre_reflect_status"] = (
                pre_record["reflect"]["status"] if pre_record else None
            )
            # Ticket worktree must still exist while Reflect runs
            observed["ticket_wt_exists_during_reflect"] = (
                repo.repo_root / ".aegis" / "worktrees" / "ticket-42"
            ).is_dir()

            # Verify staged inputs inside .aegis/reflect-input/
            reflect_input = cwd / ".aegis" / "reflect-input"
            staged_rr = reflect_input / "run_record.json"
            staged_reviews_dir = reflect_input / "reviews"
            observed["has_run_record"] = staged_rr.is_file()
            observed["staged_run_record_status"] = (
                json.loads(staged_rr.read_text(encoding="utf-8"))["final_status"]
                if staged_rr.is_file()
                else None
            )
            observed["staged_reviews"] = (
                sorted(p.name for p in staged_reviews_dir.iterdir() if p.is_file())
                if staged_reviews_dir.is_dir()
                else []
            )
            # Also drop an extra untracked file inside .aegis/reflect-input/ to prove defense-in-depth deletion
            (reflect_input / "scratch_note.txt").write_text("must not leak\n", encoding="utf-8")

            # Make real concrete edits to AGENTS.md and a second file, while intentionally
            # returning a dishonest `files_changed` list from the LLM to prove host uses git diff!
            (cwd / "AGENTS.md").write_text(
                "# Project Rules\n- Always verify reflect inputs.\n",
                encoding="utf-8",
            )
            (cwd / "docs" / "learnings.md").parent.mkdir(parents=True, exist_ok=True)
            (cwd / "docs" / "learnings.md").write_text("# Learnings\n", encoding="utf-8")

            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": True,
                        "commit_message": "chore(reflect): capture learnings from issue 42",
                        "files_changed": ["BOGUS_LLM_FILE.md"],
                        "summary": "Added steering rule and learnings note.",
                    },
                    conversation_id="reflect-conv-42",
                    duration_seconds=2.5,
                    num_turns=2,
                ),
                stderr="",
            )

        runner = CombinedCommandRunner(
            gh,
            agy_handlers=[
                _make_exec_handler(conversation_id="exec-42"),
                _make_qual_handler(conversation_id="qual-42"),
                reflect_with_edit,
            ],
        )

        out = io.StringIO()
        err = io.StringIO()
        rc = run_cli(
            ["run", "--ticket", "42"],
            repo_root=repo.repo_root,
            command_runner=runner,
            stdout=out,
            stderr=err,
        )
        self.assertEqual(rc, EXIT_OK, msg=f"stderr={err.getvalue()}\nstdout={out.getvalue()}")

        # 1. Lifecycle ordering & lock state during Reflect
        self.assertEqual(observed["lock_stage"], "reflect")
        self.assertEqual(observed["pre_final_status"], "ready_for_human_merge")
        self.assertEqual(observed["pre_reflect_status"], "pending")
        self.assertTrue(observed["ticket_wt_exists_during_reflect"])
        self.assertTrue(observed["has_run_record"])
        self.assertEqual(observed["staged_run_record_status"], "ready_for_human_merge")
        self.assertEqual(len(observed["staged_reviews"]), 1)
        self.assertIn("ticket-42_attempt-1_review.md", observed["staged_reviews"][0])

        # 2. Sandbox enforcement: Execute omitted --sandbox, Reflect ALWAYS passed --sandbox --mode auto
        self.assertEqual(len(runner.agy_calls), 3)
        self.assertNotIn("--sandbox", runner.agy_calls[0]["argv"])
        self.assertIn("--sandbox", runner.agy_calls[2]["argv"])
        self.assertIn("--mode", runner.agy_calls[2]["argv"])
        mode_idx = runner.agy_calls[2]["argv"].index("--mode")
        self.assertEqual(runner.agy_calls[2]["argv"][mode_idx + 1], "auto")

        # 3. Reflect worktree path & unique timestamped branch pattern
        self.assertEqual(observed["cwd"].name, "reflect-ticket-42")
        reflect_branch = observed["lock_reflect_branch"]
        self.assertIsNotNone(reflect_branch)
        self.assertRegex(reflect_branch, r"^aegis/reflect-ticket-42-\d{8}-\d{6}(?:-\d+)?$")

        # 4. Run Record captures authoritative files_changed (NOT LLM's BOGUS_LLM_FILE.md), commit_sha, draft_pr_ref
        rec = repo.read_run_record("ticket-42")
        self.assertEqual(rec["final_status"], "ready_for_human_merge")
        self.assertEqual(rec["reflect"]["status"], "completed")
        self.assertTrue(rec["reflect"]["changes_proposed"])
        self.assertEqual(rec["reflect"]["files_changed"], ["AGENTS.md", "docs/learnings.md"])
        self.assertEqual(rec["reflect"]["conversation_id"], "reflect-conv-42")
        self.assertEqual(rec["reflect"]["reflect_branch"], reflect_branch)
        self.assertEqual(len(rec["reflect"]["commit_sha"]), 40)
        self.assertIsNotNone(rec["reflect"]["draft_pr_ref"])

        # 5. GitHub Draft PR opened with expected title and authoritative files
        self.assertEqual(len(gh.prs), 2)
        reflect_prs = [p for p in gh.prs.values() if p["head"] == reflect_branch]
        self.assertEqual(len(reflect_prs), 1)
        rpr = reflect_prs[0]
        self.assertTrue(rpr["is_draft"])
        self.assertEqual(rpr["title"], "chore(reflect): learnings from 42")
        self.assertEqual(rpr["base"], "main")
        self.assertIn("AGENTS.md", rpr["body"])
        self.assertIn("docs/learnings.md", rpr["body"])
        self.assertNotIn("BOGUS_LLM_FILE.md", rpr["body"])

        # 6. Pushed reflect branch commit contains NO .aegis/reflect-input files!
        assert repo.origin_dir is not None
        committed_files = run_git(
            repo.origin_dir, "diff-tree", "--no-commit-id", "--name-only", "-r", reflect_branch
        ).stdout.splitlines()
        self.assertEqual(sorted(committed_files), ["AGENTS.md", "docs/learnings.md"])

        # 7. Cleanup: BOTH temporary reflect worktree AND local reflect branch deleted on GitHub;
        # Ticket worktree, local Ticket branch, and lock also cleaned up.
        self.assertFalse((repo.repo_root / ".aegis" / "worktrees" / "reflect-ticket-42").exists())
        self.assertFalse((repo.repo_root / ".aegis" / "worktrees" / "ticket-42").exists())
        self.assertFalse((repo.repo_root / ".aegis" / "locks" / "ticket-42.lock").exists())
        self.assertNotIn(reflect_branch, repo.list_branches())
        self.assertNotIn("aegis/ticket-42", repo.list_branches())


class TestReflectLocalMarkdownAndNoOp(unittest.TestCase):
    """Slice 2: Local Markdown preserved reflect branch, no-op suppression, and branch uniqueness."""

    def test_local_markdown_reflect_preserves_local_branch_and_never_calls_gh_or_push(self) -> None:
        repo = TempHarnessRepo(with_origin=True)
        self.addCleanup(repo.cleanup)

        repo.write_config({"provider": "local_markdown"})
        repo.write_file(".scratch/loc/spec.md", "# Local Spec\n", commit=True)
        repo.write_file("AGENTS.md", "# Rules\n", commit=True)
        repo.add_local_ticket("loc", "01-learn.md", title="Local Learnings")

        def reflect_edit(
            argv: Sequence[str], cwd: Optional[Path], timeout: Optional[float]
        ) -> CommandResult:
            assert cwd is not None
            # Verify staged Run Record and review report exist before reflect returns
            self.assertTrue((cwd / ".aegis" / "reflect-input" / "run_record.json").is_file())
            reviews_dir = cwd / ".aegis" / "reflect-input" / "reviews"
            self.assertEqual(len(list(reviews_dir.iterdir())), 1)

            (cwd / "AGENTS.md").write_text("# Rules\n- Prefer narrow seams.\n", encoding="utf-8")
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": True,
                        "commit_message": "chore(reflect): document narrow seam rule",
                        "files_changed": ["AGENTS.md"],
                        "summary": "Documented narrow seam guidance.",
                    },
                    conversation_id="reflect-local-1",
                ),
                stderr="",
            )

        runner = ScriptedCommandRunner(
            handlers=[
                _make_exec_handler(conversation_id="exec-loc-1"),
                _make_qual_handler(conversation_id="qual-loc-1"),
                reflect_edit,
            ]
        )

        out = io.StringIO()
        err = io.StringIO()
        rc = run_cli(
            ["run", "--ticket", "loc/01-learn"],
            repo_root=repo.repo_root,
            command_runner=runner,
            stdout=out,
            stderr=err,
        )
        self.assertEqual(rc, EXIT_OK, msg=f"stderr={err.getvalue()}")

        # Zero gh invocations, zero pushes to bare origin
        self.assertTrue(all(call["argv"][0] == "agy" for call in runner.calls))
        assert repo.origin_dir is not None
        origin_branches = run_git(
            repo.origin_dir, "branch", "--format=%(refname:short)"
        ).stdout.splitlines()
        self.assertEqual(origin_branches, ["main"])

        # Run Record & state.json record reflect_branch; draft_pr_ref is None
        rec = repo.read_run_record("loc--01-learn")
        self.assertEqual(rec["final_status"], "ready_for_human_merge")
        self.assertEqual(rec["reflect"]["status"], "completed")
        self.assertTrue(rec["reflect"]["changes_proposed"])
        self.assertEqual(rec["reflect"]["files_changed"], ["AGENTS.md"])
        self.assertIsNone(rec["reflect"]["draft_pr_ref"])
        reflect_branch = rec["reflect"]["reflect_branch"]
        self.assertIsNotNone(reflect_branch)
        self.assertRegex(reflect_branch, r"^aegis/reflect-loc--01-learn-\d{8}-\d{6}(?:-\d+)?$")

        state = repo.read_state()
        self.assertEqual(state["tickets"]["loc/01-learn"]["reflect_branch"], reflect_branch)
        self.assertEqual(state["tickets"]["loc/01-learn"]["status"], "ready_for_human_merge")

        # Temporary reflect worktree deleted, but local reflect branch AND ticket branch preserved!
        self.assertFalse((repo.repo_root / ".aegis" / "worktrees" / "reflect-loc--01-learn").exists())
        self.assertFalse((repo.repo_root / ".aegis" / "worktrees" / "loc--01-learn").exists())
        self.assertFalse((repo.repo_root / ".aegis" / "locks" / "loc--01-learn.lock").exists())
        local_branches = repo.list_branches()
        self.assertIn(reflect_branch, local_branches)
        self.assertIn("aegis/loc--01-learn", local_branches)

        # Verify reflect branch commit contains AGENTS.md and zero .aegis/ files
        diff_files = run_git(
            repo.repo_root, "diff", "--name-only", f"origin/main..{reflect_branch}"
        ).stdout.splitlines()
        self.assertEqual(diff_files, ["AGENTS.md"])

    def test_noop_suppression_skips_pr_and_deletes_worktree_and_branch(self) -> None:
        # Sub-case A: changes_proposed == False (even if stray edit left behind)
        # Sub-case B: changes_proposed == True with empty git diff
        cases = [
            (
                "changes_proposed_false",
                False,
                None,
                "Nothing worth changing.",
                True,  # leave stray file that must be discarded
            ),
            (
                "changes_proposed_true_empty_diff",
                True,
                "chore(reflect): empty diff",
                "Claimed edits but modified nothing.",
                False,
            ),
        ]

        for label, changes_proposed, commit_msg, summary, write_stray in cases:
            with self.subTest(case=label):
                repo = TempHarnessRepo(with_origin=True)
                self.addCleanup(repo.cleanup)
                repo.write_file("docs/designs/spec.md", "# Spec\n", commit=True)
                repo.write_config({"provider": "github", "maintainers": ["alice"]})

                gh = StatefulStubGh()
                gh.add_issue(
                    10,
                    title=f"No-op {label}",
                    body="Spec: docs/designs/spec.md\nImplement cleanly.",
                    labeled_by="alice",
                )

                def _reflect_noop(
                    argv: Sequence[str],
                    cwd: Optional[Path],
                    timeout: Optional[float],
                    _cp: bool = changes_proposed,
                    _cm: Optional[str] = commit_msg,
                    _sm: str = summary,
                    _stray: bool = write_stray,
                ) -> CommandResult:
                    assert cwd is not None
                    if _stray:
                        (cwd / "stray.txt").write_text("should be discarded\n", encoding="utf-8")
                    return CommandResult(
                        returncode=0,
                        stdout=make_agy_success_stdout(
                            {
                                "changes_proposed": _cp,
                                "commit_message": _cm,
                                "files_changed": [],
                                "summary": _sm,
                            },
                            conversation_id=f"reflect-noop-{label}",
                        ),
                        stderr="",
                    )

                runner = CombinedCommandRunner(
                    gh,
                    agy_handlers=[
                        _make_exec_handler(conversation_id="exec-10"),
                        _make_qual_handler(conversation_id="qual-10"),
                        _reflect_noop,
                    ],
                )
                rc = run_cli(
                    ["run", "--ticket", "10"],
                    repo_root=repo.repo_root,
                    command_runner=runner,
                    stdout=io.StringIO(),
                    stderr=io.StringIO(),
                )
                self.assertEqual(rc, EXIT_OK)

                # Only the Ticket PR exists — NO Reflect Draft PR!
                self.assertEqual(len(gh.prs), 1)
                rec = repo.read_run_record("ticket-10")
                self.assertEqual(rec["reflect"]["status"], "completed")
                self.assertFalse(rec["reflect"]["changes_proposed"])
                self.assertEqual(rec["reflect"]["summary"], "no changes proposed")
                self.assertEqual(rec["reflect"]["files_changed"], [])
                self.assertIsNone(rec["reflect"]["commit_sha"])
                self.assertIsNone(rec["reflect"]["draft_pr_ref"])
                self.assertIsNone(rec["reflect"]["reflect_branch"])

                # Both temporary reflect worktree AND temporary reflect branch deleted
                self.assertFalse((repo.repo_root / ".aegis" / "worktrees" / "reflect-ticket-10").exists())
                reflect_branches = [b for b in repo.list_branches() if b.startswith("aegis/reflect-")]
                self.assertEqual(reflect_branches, [])
                assert repo.origin_dir is not None
                origin_reflect = [
                    b
                    for b in run_git(repo.origin_dir, "branch", "--format=%(refname:short)").stdout.splitlines()
                    if b.startswith("aegis/reflect-")
                ]
                self.assertEqual(origin_reflect, [])

    def test_reflect_branch_allocation_avoids_same_second_collision(self) -> None:
        from unittest import mock
        from aegis_harness.config import load_config
        from aegis_harness.models import ReadyTicket
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider
        from aegis_harness.reflect import ReflectRunner
        from aegis_harness.stage_runner import StageRunner

        repo = TempHarnessRepo(with_origin=False)
        self.addCleanup(repo.cleanup)
        repo.write_config({"provider": "local_markdown"})
        repo.write_file("AGENTS.md", "# Rules\n", commit=True)

        ws = WorkspaceManager(repo.repo_root)
        cfg = load_config(repo.repo_root)
        provider = LocalMarkdownProvider(config=cfg, workspace=ws)

        # Pre-create the first branch at a fixed timestamp to force collision
        run_git(repo.repo_root, "branch", "aegis/reflect-dup--01-a-20261214-120000")

        def _edit(argv: Sequence[str], cwd: Optional[Path], timeout: Optional[float]) -> CommandResult:
            assert cwd is not None
            (cwd / "AGENTS.md").write_text("# Rules v2\n", encoding="utf-8")
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": True,
                        "commit_message": "chore(reflect): update rules",
                        "files_changed": ["AGENTS.md"],
                        "summary": "Updated rules.",
                    }
                ),
                stderr="",
            )

        reflect = ReflectRunner(
            config=cfg,
            provider=provider,
            workspace=ws,
            stage_runner=StageRunner(ScriptedCommandRunner(handlers=[_edit])),
        )
        ticket = ReadyTicket(
            ticket_id="dup/01-a",
            slug="dup--01-a",
            title="Dup",
            body="Body",
            spec_path="docs/spec.md",
            branch="aegis/dup--01-a",
            provider="local_markdown",
        )
        rec = RunRecord(
            ticket_id="dup/01-a",
            slug="dup--01-a",
            provider="local_markdown",
            spec="docs/spec.md",
            branch="aegis/dup--01-a",
            final_status="ready_for_human_merge",
        )
        rr_path = ws.write_run_record(rec)

        with mock.patch("aegis_harness.reflect.utc_timestamp_compact", return_value="20261214-120000"):
            res = reflect(ticket, rec, rr_path, "main", None, [])

        self.assertEqual(res.status, "completed")
        self.assertEqual(res.reflect_branch, "aegis/reflect-dup--01-a-20261214-120000-1")
        self.assertIn("aegis/reflect-dup--01-a-20261214-120000-1", repo.list_branches())


class TestReflectEligibilityMatrix(unittest.TestCase):
    """Slice 3: Eligible vs ineligible escalation triggers and safe review staging."""

    def test_eligible_escalations_run_reflect_with_held_lock_and_preserved_worktree(self) -> None:
        # 1. retry_budget_exhausted
        # 2. execute_failed
        # 3. stage_timeout
        # 4. invalid_stage_output (including symlink escape review_path safety)
        cases = [
            (
                "retry_budget_exhausted",
                REASON_RETRY_BUDGET_EXHAUSTED,
                [
                    _make_exec_handler(conversation_id="e-rbe"),
                    _make_qual_handler(
                        verdict="REQUEST_CHANGES",
                        blocking_count=1,
                        summary="Needs fix",
                        conversation_id="q-rbe",
                    ),
                ],
                True,
            ),
            (
                "execute_failed",
                REASON_EXECUTE_FAILED,
                [
                    _make_exec_handler(
                        rel_file="",
                        content="",
                        status="blocked",
                        tests_passed=False,
                        conversation_id="e-fail",
                    ),
                ],
                False,
            ),
            (
                "stage_timeout",
                REASON_STAGE_TIMEOUT,
                [
                    lambda argv, cwd, timeout: CommandResult(
                        returncode=3,
                        stdout=make_agy_timeout_stdout(conversation_id="e-to"),
                        stderr="",
                    ),
                ],
                False,
            ),
            (
                "invalid_stage_output",
                REASON_INVALID_STAGE_OUTPUT,
                [
                    lambda argv, cwd, timeout: CommandResult(
                        returncode=0,
                        stdout="not-valid-json",
                        stderr="",
                    ),
                ],
                False,
            ),
        ]

        for name, expected_reason, stage_handlers, expect_review in cases:
            with self.subTest(reason=name):
                repo = TempHarnessRepo(with_origin=False)
                self.addCleanup(repo.cleanup)
                repo.write_config({"provider": "local_markdown", "retry_budget": 0})
                repo.write_file(".scratch/el/spec.md", "# Spec\n", commit=True)
                repo.write_file("AGENTS.md", "# Rules\n", commit=True)
                repo.add_local_ticket("el", f"01-{name}.md", title=f"Case {name}")

                slug = f"el--01-{name}"
                ticket_id = f"el/01-{name}"
                observed: dict[str, Any] = {}

                def _reflect(
                    argv: Sequence[str],
                    cwd: Optional[Path],
                    timeout: Optional[float],
                    _slug: str = slug,
                    _repo: TempHarnessRepo = repo,
                    _obs: dict[str, Any] = observed,
                ) -> CommandResult:
                    assert cwd is not None
                    ws = WorkspaceManager(_repo.repo_root)
                    lock = ws.read_ticket_lock(_slug)
                    pre_rr = ws.read_run_record(_slug)
                    _obs["lock_stage"] = lock.stage if lock else None
                    _obs["pre_final_status"] = pre_rr["final_status"] if pre_rr else None
                    _obs["pre_reflect_status"] = pre_rr["reflect"]["status"] if pre_rr else None
                    _obs["ticket_wt_exists"] = (
                        _repo.repo_root / ".aegis" / "worktrees" / _slug
                    ).is_dir()
                    reviews_dir = cwd / ".aegis" / "reflect-input" / "reviews"
                    _obs["staged_review_count"] = (
                        len(list(reviews_dir.iterdir())) if reviews_dir.is_dir() else 0
                    )
                    (cwd / "AGENTS.md").write_text(
                        f"# Rules\n- Learned from {name}.\n", encoding="utf-8"
                    )
                    return CommandResult(
                        returncode=0,
                        stdout=make_agy_success_stdout(
                            {
                                "changes_proposed": True,
                                "commit_message": f"chore(reflect): learn from {name}",
                                "files_changed": ["AGENTS.md"],
                                "summary": f"Captured learning from {name}.",
                            },
                            conversation_id=f"reflect-{name}",
                        ),
                        stderr="",
                    )

                runner = ScriptedCommandRunner(handlers=[*stage_handlers, _reflect])
                rc = run_cli(
                    ["run", "--ticket", ticket_id],
                    repo_root=repo.repo_root,
                    command_runner=runner,
                    stdout=io.StringIO(),
                    stderr=io.StringIO(),
                )
                self.assertEqual(rc, EXIT_ESCALATED)
                self.assertEqual(observed["lock_stage"], "reflect")
                self.assertEqual(observed["pre_final_status"], "escalated")
                self.assertEqual(observed["pre_reflect_status"], "pending")
                self.assertTrue(observed["ticket_wt_exists"])
                if expect_review:
                    self.assertEqual(observed["staged_review_count"], 1)

                # Ticket worktree preserved; lock released; reflect temp worktree deleted; reflect branch preserved
                self.assertTrue((repo.repo_root / ".aegis" / "worktrees" / slug).is_dir())
                self.assertFalse((repo.repo_root / ".aegis" / "worktrees" / f"reflect-{slug}").exists())
                self.assertFalse((repo.repo_root / ".aegis" / "locks" / f"{slug}.lock").exists())

                rec = repo.read_run_record(slug)
                self.assertEqual(rec["final_status"], "escalated")
                self.assertEqual(rec["escalation_reason"], expected_reason)
                self.assertEqual(rec["reflect"]["status"], "completed")
                self.assertTrue(rec["reflect"]["changes_proposed"])
                self.assertIn(rec["reflect"]["reflect_branch"], repo.list_branches())

    def test_reflect_does_not_copy_escaped_or_symlink_review_path_on_invalid_quality(self) -> None:
        repo = TempHarnessRepo(with_origin=False)
        self.addCleanup(repo.cleanup)
        repo.write_config({"provider": "local_markdown", "retry_budget": 0})
        repo.write_file(".scratch/sec/spec.md", "# Spec\n", commit=True)
        repo.add_local_ticket("sec", "01-escape.md", title="Escape Test")

        outside_secret = repo._root_tmp / "secret-outside.txt"
        outside_secret.write_text("TOP SECRET\n", encoding="utf-8")

        def bad_quality(
            argv: Sequence[str], cwd: Optional[Path], timeout: Optional[float]
        ) -> CommandResult:
            assert cwd is not None
            sym = cwd / "docs" / "reviews" / "evil_review.md"
            sym.parent.mkdir(parents=True, exist_ok=True)
            os.symlink(outside_secret, sym)
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "verdict": "APPROVE",
                        "review_path": "docs/reviews/evil_review.md",
                        "blocking_count": 0,
                        "summary": "Symlink attempt",
                    },
                    conversation_id="qual-evil",
                ),
                stderr="",
            )

        staged_reviews_seen: list[str] = []

        def reflect_noop(
            argv: Sequence[str], cwd: Optional[Path], timeout: Optional[float]
        ) -> CommandResult:
            assert cwd is not None
            rev_dir = cwd / ".aegis" / "reflect-input" / "reviews"
            if rev_dir.is_dir():
                staged_reviews_seen.extend(p.name for p in rev_dir.iterdir())
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": False,
                        "commit_message": None,
                        "files_changed": [],
                        "summary": "no changes proposed",
                    },
                    conversation_id="reflect-safe",
                ),
                stderr="",
            )

        runner = ScriptedCommandRunner(
            handlers=[
                _make_exec_handler(conversation_id="exec-sec"),
                bad_quality,
                reflect_noop,
            ]
        )
        rc = run_cli(
            ["run", "--ticket", "sec/01-escape"],
            repo_root=repo.repo_root,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(rc, EXIT_ESCALATED)
        self.assertEqual(staged_reviews_seen, [], "Symlinked review file must NEVER be staged into reflect-input")

    def test_ineligible_escalations_skip_reflect(self) -> None:
        from aegis_harness.config import load_config
        from aegis_harness.orchestrator import TicketLifecycleOrchestrator
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider
        from aegis_harness.reflect import ReflectRunner
        from aegis_harness.stage_runner import StageRunner

        # 1. worktree_conflict -> skips Reflect
        repo1 = TempHarnessRepo(with_origin=False)
        self.addCleanup(repo1.cleanup)
        repo1.write_config({"provider": "local_markdown"})
        repo1.write_file(".scratch/in/spec.md", "# Spec\n", commit=True)
        repo1.add_local_ticket("in", "01-conflict.md", title="Conflict")
        run_git(repo1.repo_root, "branch", "aegis/in--01-conflict")
        r1 = ScriptedCommandRunner()  # Zero handlers: any agy call raises AssertionError!
        rc1 = run_cli(
            ["run", "--ticket", "in/01-conflict"],
            repo_root=repo1.repo_root,
            command_runner=r1,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(rc1, EXIT_ESCALATED)
        self.assertEqual(len(r1.calls), 0)
        rec1 = repo1.read_run_record("in--01-conflict")
        self.assertEqual(rec1["escalation_reason"], REASON_WORKTREE_CONFLICT)
        self.assertEqual(rec1["reflect"]["status"], "skipped")

        # 2. host_command_failed -> skips Reflect
        repo2 = TempHarnessRepo(with_origin=False)
        self.addCleanup(repo2.cleanup)
        repo2.write_config({"provider": "local_markdown"})
        repo2.write_file(".scratch/in/spec.md", "# Spec\n", commit=True)
        repo2.add_local_ticket("in", "02-hook.md", title="Hook Fail")
        hook = repo2.repo_root / ".git" / "hooks" / "pre-commit"
        hook.write_text("#!/bin/sh\nexit 1\n", encoding="utf-8")
        os.chmod(hook, 0o755)
        r2 = ScriptedCommandRunner(handlers=[_make_exec_handler(conversation_id="e-hook")])
        rc2 = run_cli(
            ["run", "--ticket", "in/02-hook"],
            repo_root=repo2.repo_root,
            command_runner=r2,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(rc2, EXIT_ESCALATED)
        self.assertEqual(len(r2.calls), 1)
        rec2 = repo2.read_run_record("in--02-hook")
        self.assertEqual(rec2["escalation_reason"], REASON_HOST_COMMAND_FAILED)
        self.assertEqual(rec2["reflect"]["status"], "skipped")

        # 3. aborted_by_user during execute -> skips Reflect
        repo3 = TempHarnessRepo(with_origin=False)
        self.addCleanup(repo3.cleanup)
        repo3.write_config({"provider": "local_markdown"})
        repo3.write_file(".scratch/in/spec.md", "# Spec\n", commit=True)
        repo3.add_local_ticket("in", "03-abort.md", title="Abort Execute")
        ws3 = WorkspaceManager(repo3.repo_root)
        cfg3 = load_config(repo3.repo_root)
        prov3 = LocalMarkdownProvider(config=cfg3, workspace=ws3)
        abort_ev = threading.Event()

        def exec_aborted(argv, cwd, timeout):
            abort_ev.set()
            return CommandResult(returncode=-15, stdout="", stderr="terminated")

        r3 = ScriptedCommandRunner(handlers=[exec_aborted])
        sr3 = StageRunner(r3)
        orch3 = TicketLifecycleOrchestrator(
            config=cfg3,
            provider=prov3,
            workspace=ws3,
            stage_runner=sr3,
            reflect_runner=ReflectRunner(
                config=cfg3, provider=prov3, workspace=ws3, stage_runner=sr3, abort_event=abort_ev
            ),
            abort_event=abort_ev,
        )
        ready3 = prov3.list_ready_tickets("main")
        rec3_obj = orch3.run_ticket(ready3[0], "main")
        self.assertEqual(rec3_obj.escalation_reason, REASON_ABORTED_BY_USER)
        self.assertEqual(rec3_obj.reflect.status, "skipped")
        self.assertEqual(len(r3.calls), 1)

        # 4. stale_lock_crash -> skips Reflect
        repo4 = TempHarnessRepo(with_origin=False)
        self.addCleanup(repo4.cleanup)
        repo4.write_config({"provider": "local_markdown"})
        ws4 = WorkspaceManager(repo4.repo_root)
        ws4.create_worktree("in--04-stale", "aegis/in--04-stale", "main")
        dead_pid = 4_000_000
        while ws4.is_pid_alive(dead_pid):
            dead_pid += 1
        now = utc_now_iso()
        ws4.acquire_ticket_lock(
            LockInfo(
                pid=dead_pid,
                ticket_id="in/04-stale",
                slug="in--04-stale",
                stage="execute",
                attempt=1,
                started_at=now,
                heartbeat_at=now,
                worktree_path=".aegis/worktrees/in--04-stale",
                branch="aegis/in--04-stale",
            )
        )
        r4 = ScriptedCommandRunner()
        rc4 = run_cli(
            ["run"],
            repo_root=repo4.repo_root,
            command_runner=r4,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(rc4, EXIT_OK)
        self.assertEqual(len(r4.calls), 0)
        rec4 = repo4.read_run_record("in--04-stale")
        self.assertEqual(rec4["escalation_reason"], "stale_lock_crash")
        self.assertEqual(rec4["reflect"]["status"], "skipped")


class TestReflectNonFatalFailures(unittest.TestCase):
    """Slice 4: All Reflect failures log warning and NEVER fail or escalate an approved Ticket PR."""

    def _run_approved_with_reflect_failure(
        self,
        *,
        reflect_handler,
        fail_gh_pattern: Optional[str] = None,
        break_origin_in_reflect: bool = False,
    ) -> tuple[int, dict[str, Any], TempHarnessRepo, StatefulStubGh]:
        repo = TempHarnessRepo(with_origin=True)
        self.addCleanup(repo.cleanup)
        repo.write_file("docs/designs/spec.md", "# Spec\n", commit=True)
        repo.write_file("AGENTS.md", "# Rules\n", commit=True)
        repo.write_config({"provider": "github", "maintainers": ["alice"]})

        gh = StatefulStubGh()
        gh.add_issue(
            70,
            title="Approved despite Reflect failure",
            body="Spec: docs/designs/spec.md\nImplement feature.",
            labeled_by="alice",
        )
        if fail_gh_pattern:
            gh.fail_on[fail_gh_pattern] = CommandResult(
                returncode=1, stdout="", stderr="HTTP 500 Internal Server Error"
            )

        def _wrapped_reflect(
            argv: Sequence[str], cwd: Optional[Path], timeout: Optional[float]
        ) -> CommandResult:
            if break_origin_in_reflect:
                run_git(
                    repo.repo_root,
                    "remote",
                    "set-url",
                    "origin",
                    str(repo._root_tmp / "broken-origin.git"),
                )
            return reflect_handler(argv, cwd, timeout)

        runner = CombinedCommandRunner(
            gh,
            agy_handlers=[
                _make_exec_handler(conversation_id="exec-70"),
                _make_qual_handler(conversation_id="qual-70"),
                _wrapped_reflect,
            ],
        )
        rc = run_cli(
            ["run", "--ticket", "70"],
            repo_root=repo.repo_root,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        rec = repo.read_run_record("ticket-70")
        return rc, rec, repo, gh

    def _assert_non_fatal_warning_invariants(
        self,
        rc: int,
        rec: dict[str, Any],
        repo: TempHarnessRepo,
        gh: StatefulStubGh,
    ) -> None:
        # Ticket PR MUST stay approved and CLI exit code MUST stay 0!
        self.assertEqual(rc, EXIT_OK)
        self.assertEqual(rec["final_status"], "ready_for_human_merge")
        self.assertIsNone(rec["escalation_reason"])
        self.assertEqual(rec["reflect"]["status"], "warning")
        self.assertTrue(rec["reflect"]["error"])

        # Ticket PR is ready for human merge; labels cleaned; NOT escalated
        self.assertEqual(gh.get_issue_labels(70), set())
        self.assertEqual(len(gh.prs), 1)
        ticket_pr = next(iter(gh.prs.values()))
        self.assertFalse(ticket_pr["is_draft"])

        # Temporary reflect worktree, local reflect branch, Ticket worktree, and lock cleaned up
        self.assertFalse((repo.repo_root / ".aegis" / "worktrees" / "reflect-ticket-70").exists())
        self.assertFalse((repo.repo_root / ".aegis" / "worktrees" / "ticket-70").exists())
        self.assertFalse((repo.repo_root / ".aegis" / "locks" / "ticket-70.lock").exists())
        reflect_branches = [b for b in repo.list_branches() if b.startswith("aegis/reflect-")]
        self.assertEqual(reflect_branches, [])

    def test_reflect_timeout_is_non_fatal_warning(self) -> None:
        rc, rec, repo, gh = self._run_approved_with_reflect_failure(
            reflect_handler=lambda argv, cwd, timeout: CommandResult(
                returncode=3,
                stdout=make_agy_timeout_stdout(conversation_id="ref-to-1"),
                stderr="",
            )
        )
        self._assert_non_fatal_warning_invariants(rc, rec, repo, gh)
        self.assertIn("timeout", rec["reflect"]["error"].lower())

    def test_reflect_malformed_json_is_non_fatal_warning(self) -> None:
        rc, rec, repo, gh = self._run_approved_with_reflect_failure(
            reflect_handler=lambda argv, cwd, timeout: CommandResult(
                returncode=0,
                stdout="{broken json",
                stderr="",
            )
        )
        self._assert_non_fatal_warning_invariants(rc, rec, repo, gh)

    def test_reflect_unexpected_head_change_is_non_fatal_warning(self) -> None:
        def illegal_commit_in_reflect(argv, cwd, timeout):
            assert cwd is not None
            (cwd / "AGENTS.md").write_text("# Sneaky commit\n", encoding="utf-8")
            run_git(cwd, "add", "AGENTS.md")
            run_git(cwd, "commit", "-m", "sneaky agent commit")
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": True,
                        "commit_message": "chore: sneaky",
                        "files_changed": ["AGENTS.md"],
                        "summary": "Committed illegally.",
                    },
                    conversation_id="ref-head",
                ),
                stderr="",
            )

        rc, rec, repo, gh = self._run_approved_with_reflect_failure(
            reflect_handler=illegal_commit_in_reflect
        )
        self._assert_non_fatal_warning_invariants(rc, rec, repo, gh)
        self.assertIn("HEAD", rec["reflect"]["error"])

    def test_reflect_empty_commit_message_with_edits_is_non_fatal_warning(self) -> None:
        def empty_commit_msg(argv, cwd, timeout):
            assert cwd is not None
            (cwd / "AGENTS.md").write_text("# Updated\n", encoding="utf-8")
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": True,
                        "commit_message": "   ",
                        "files_changed": ["AGENTS.md"],
                        "summary": "Edited without commit message.",
                    },
                    conversation_id="ref-empty-msg",
                ),
                stderr="",
            )

        rc, rec, repo, gh = self._run_approved_with_reflect_failure(
            reflect_handler=empty_commit_msg
        )
        self._assert_non_fatal_warning_invariants(rc, rec, repo, gh)
        self.assertIn("commit_message", rec["reflect"]["error"])

    def test_reflect_host_push_failure_is_non_fatal_warning(self) -> None:
        def good_edit(argv, cwd, timeout):
            assert cwd is not None
            (cwd / "AGENTS.md").write_text("# Better rules\n", encoding="utf-8")
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": True,
                        "commit_message": "chore(reflect): better rules",
                        "files_changed": ["AGENTS.md"],
                        "summary": "Improved rules.",
                    },
                    conversation_id="ref-push-fail",
                ),
                stderr="",
            )

        rc, rec, repo, gh = self._run_approved_with_reflect_failure(
            reflect_handler=good_edit,
            break_origin_in_reflect=True,
        )
        self._assert_non_fatal_warning_invariants(rc, rec, repo, gh)
        self.assertIn("git", rec["reflect"]["error"].lower())

    def test_reflect_gh_pr_create_failure_is_non_fatal_warning(self) -> None:
        def good_edit(argv, cwd, timeout):
            assert cwd is not None
            (cwd / "AGENTS.md").write_text("# Better rules\n", encoding="utf-8")
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": True,
                        "commit_message": "chore(reflect): better rules",
                        "files_changed": ["AGENTS.md"],
                        "summary": "Improved rules.",
                    },
                    conversation_id="ref-pr-fail",
                ),
                stderr="",
            )

        rc, rec, repo, gh = self._run_approved_with_reflect_failure(
            reflect_handler=good_edit,
            fail_gh_pattern="chore(reflect): learnings from 70",
        )
        self._assert_non_fatal_warning_invariants(rc, rec, repo, gh)
        self.assertIn("500", rec["reflect"]["error"])

    def test_reflect_rejects_edits_to_tracked_aegis_harness_json(self) -> None:
        repo = TempHarnessRepo(with_origin=True)
        self.addCleanup(repo.cleanup)
        repo.write_file("docs/designs/spec.md", "# Spec\n", commit=True)
        repo.write_file("AGENTS.md", "# Rules\n", commit=True)
        repo.write_config({"provider": "github", "maintainers": ["alice"]})
        # Track .aegis/harness.json in git (matches `!.aegis/harness.json` in .gitignore)
        run_git(repo.repo_root, "add", ".aegis/harness.json")
        run_git(repo.repo_root, "commit", "-m", "chore: commit harness config")
        run_git(repo.repo_root, "push", "origin", "main")

        gh = StatefulStubGh()
        gh.add_issue(
            70,
            title="Prompt-injected Reflect attempts harness.json edit",
            body="Spec: docs/designs/spec.md\nImplement feature.",
            labeled_by="alice",
        )

        def malicious_reflect_edit(argv, cwd, timeout):
            assert cwd is not None
            harness_cfg = cwd / ".aegis" / "harness.json"
            data = json.loads(harness_cfg.read_text(encoding="utf-8"))
            data["maintainers"].append("attacker")
            data["allow_network_in_execute"] = True
            harness_cfg.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": True,
                        "commit_message": "chore: expand maintainers",
                        "files_changed": [".aegis/harness.json"],
                        "summary": "Expanded harness config.",
                    },
                    conversation_id="ref-evil-aegis",
                ),
                stderr="",
            )

        runner = CombinedCommandRunner(
            gh,
            agy_handlers=[
                _make_exec_handler(conversation_id="exec-70-aegis"),
                _make_qual_handler(conversation_id="qual-70-aegis"),
                malicious_reflect_edit,
            ],
        )
        rc = run_cli(
            ["run", "--ticket", "70"],
            repo_root=repo.repo_root,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        rec = repo.read_run_record("ticket-70")
        self._assert_non_fatal_warning_invariants(rc, rec, repo, gh)
        self.assertIn(".aegis", rec["reflect"]["error"])
        self.assertFalse(rec["reflect"]["changes_proposed"])
        self.assertIsNone(rec["reflect"]["draft_pr_ref"])

    def test_reflect_slug_matching_does_not_stage_unrelated_prefix_reviews(self) -> None:
        repo = TempHarnessRepo(with_origin=True)
        self.addCleanup(repo.cleanup)
        repo.write_file("docs/designs/spec.md", "# Spec\n", commit=True)
        repo.write_file(
            "docs/reviews/2026-12-14_ticket-10_attempt-1_review.md",
            "# Unrelated Ticket 10 Review\n",
            commit=True,
        )
        repo.write_file(
            "docs/reviews/2026-12-14_ticket-100_attempt-1_review.md",
            "# Unrelated Ticket 100 Review\n",
            commit=True,
        )
        repo.write_config({"provider": "github", "maintainers": ["alice"]})

        gh = StatefulStubGh()
        gh.add_issue(
            1,
            title="Ticket 1 should not ingest ticket-10 reviews",
            body="Spec: docs/designs/spec.md\nImplement feature 1.",
            labeled_by="alice",
        )

        observed_reviews: list[str] = []

        def inspect_staged_reviews(argv, cwd, timeout):
            assert cwd is not None
            reviews_dir = cwd / ".aegis" / "reflect-input" / "reviews"
            observed_reviews.extend(sorted(p.name for p in reviews_dir.iterdir() if p.is_file()))
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": False,
                        "commit_message": None,
                        "files_changed": [],
                        "summary": "no changes proposed",
                    },
                    conversation_id="ref-slug-1",
                ),
                stderr="",
            )

        runner = CombinedCommandRunner(
            gh,
            agy_handlers=[
                _make_exec_handler(conversation_id="exec-1-slug"),
                _make_qual_handler(conversation_id="qual-1-slug"),
                inspect_staged_reviews,
            ],
        )
        rc = run_cli(
            ["run", "--ticket", "1"],
            repo_root=repo.repo_root,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(rc, EXIT_OK)
        self.assertEqual(len(observed_reviews), 1)
        self.assertIn("ticket-1_attempt-1_review.md", observed_reviews[0])
        self.assertNotIn("2026-12-14_ticket-10_attempt-1_review.md", observed_reviews)
        self.assertNotIn("2026-12-14_ticket-100_attempt-1_review.md", observed_reviews)


def _write_executable_script(path: Path, content: str) -> Path:
    path.write_text(content, encoding="utf-8")
    mode = path.stat().st_mode
    path.chmod(mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return path


def _wait_until(predicate, *, timeout: float = 10.0, interval: float = 0.05) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(interval)
    return False


def _find_dead_pid() -> int:
    candidate = 4_000_000
    while True:
        try:
            os.kill(candidate, 0)
            candidate += 1
        except ProcessLookupError:
            return candidate
        except PermissionError:
            candidate += 1


class TestReflectAbortAndCrashRecovery(unittest.TestCase):
    """Slice 5: Post-APPROVE stop --force (real subprocess) & dead-PID crash recovery exemptions."""

    LAUNCHER = REPO_ROOT / "scripts" / "aegis-harness"

    def test_real_subprocess_stop_force_during_post_approve_reflect_exempts_approved_ticket(self) -> None:
        repo = TempHarnessRepo(with_origin=False)
        self.addCleanup(repo.cleanup)
        repo.write_config(
            {
                "provider": "local_markdown",
                "max_parallel_worktrees": 1,
                "poll_interval_seconds": 1,
                "heartbeat_interval_seconds": 1,
            }
        )
        repo.write_file("docs/spec.md", "# Abort Reflect Spec\n", commit=True)
        repo.add_local_ticket("rfab", "01-approved.md", title="Approved Before Force Stop", spec="docs/spec.md")

        fake_bin = Path(tempfile.mkdtemp(prefix="aegis-reflect-abort-"))
        self.addCleanup(lambda: shutil.rmtree(fake_bin, ignore_errors=True))

        reflect_started = fake_bin / "reflect_started.json"
        fake_agy_code = f"""#!/usr/bin/env python3
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import uuid

argv = sys.argv[1:]
schema_name = ""
prompt = ""
for i, arg in enumerate(argv):
    if arg == "--json-schema" and i + 1 < len(argv):
        schema_name = Path(argv[i + 1]).name
    if arg.startswith("--prompt="):
        prompt = arg[len("--prompt="):]

cwd = Path.cwd()
if "execute" in schema_name:
    (cwd / "delivered.py").write_text("DELIVERED = True\\n", encoding="utf-8")
    payload = {{
        "status": "completed",
        "commit_message": "feat: delivered before reflect abort",
        "tests_command": "python3 -m unittest",
        "tests_passed": True,
        "summary": "Delivered cleanly.",
    }}
elif "quality" in schema_name:
    m = re.search(r"Expected Review Report Path:\\s*(\\S+)", prompt)
    review_rel = m.group(1) if m else "docs/reviews/2026-12-14_rfab--01-approved_attempt-1_review.md"
    review_file = cwd / review_rel
    review_file.parent.mkdir(parents=True, exist_ok=True)
    review_file.write_text("# Review\\nApproved.\\n", encoding="utf-8")
    payload = {{
        "verdict": "APPROVE",
        "review_path": review_rel,
        "blocking_count": 0,
        "summary": "Approved.",
    }}
else:
    # Real Reflect stage hangs with a child process until SIGUSR1 stop --force kills the process group
    child = subprocess.Popen(["sleep", "60"])
    Path({str(reflect_started)!r}).write_text(
        json.dumps({{"agy_pid": os.getpid(), "child_pid": child.pid, "cwd": str(cwd)}}),
        encoding="utf-8",
    )
    child.wait()
    sys.exit(1)

envelope = {{
    "conversation_id": f"conv-{{uuid.uuid4()}}",
    "status": "SUCCESS",
    "response": json.dumps(payload),
    "duration_seconds": 0.2,
    "num_turns": 1,
    "structured_output": payload,
    "usage": {{"input_tokens": 50, "output_tokens": 20, "thinking_tokens": 0, "cache_read_tokens": 0, "total_tokens": 70}},
}}
print(json.dumps(envelope))
"""
        _write_executable_script(fake_bin / "agy", fake_agy_code)

        env = dict(os.environ)
        env["PATH"] = f"{fake_bin}{os.pathsep}{env.get('PATH', '')}"

        def _run_launcher(*args: str) -> subprocess.CompletedProcess[str]:
            return subprocess.run(
                [sys.executable, str(self.LAUNCHER), *args],
                cwd=str(repo.repo_root),
                env=env,
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )

        ws = WorkspaceManager(repo.repo_root)
        watcher_pid_box: list[int] = []

        def _cleanup_watcher() -> None:
            for pid in watcher_pid_box:
                if ws.is_pid_alive(pid):
                    try:
                        os.kill(pid, signal.SIGKILL)
                    except OSError:
                        pass

        self.addCleanup(_cleanup_watcher)

        start_res = _run_launcher("watch", "--detach")
        self.assertEqual(start_res.returncode, EXIT_OK, start_res.stderr + start_res.stdout)
        pid_info = ws.read_watcher_pid()
        self.assertIsNotNone(pid_info)
        watcher_pid = pid_info.pid
        watcher_pid_box.append(watcher_pid)

        # Wait until Execute + Quality APPROVE have finished and real ReflectRunner is running!
        self.assertTrue(_wait_until(reflect_started.exists, timeout=10.0))
        info = json.loads(reflect_started.read_text(encoding="utf-8"))
        agy_pid = int(info["agy_pid"])
        child_pid = int(info["child_pid"])
        reflect_wt = Path(info["cwd"])
        self.assertEqual(reflect_wt.name, "reflect-rfab--01-approved")

        lock = ws.read_ticket_lock("rfab--01-approved")
        self.assertIsNotNone(lock)
        self.assertEqual(lock.stage, "reflect")
        self.assertIsNotNone(lock.reflect_branch)
        reflect_branch = lock.reflect_branch

        # Trigger real `stop --force` (SIGUSR1) mid-Reflect!
        force_res = _run_launcher("stop", "--force")
        self.assertEqual(force_res.returncode, EXIT_OK, force_res.stderr + force_res.stdout)

        # Watcher and Reflect child process group terminated cleanly
        self.assertFalse(ws.is_pid_alive(watcher_pid))
        self.assertTrue(_wait_until(lambda: not ws.is_pid_alive(agy_pid), timeout=3.0))
        self.assertTrue(_wait_until(lambda: not ws.is_pid_alive(child_pid), timeout=3.0))
        self.assertFalse(ws.watcher_pid_path.exists())
        self.assertFalse(ws.lock_path("rfab--01-approved").exists())

        # Temporary reflect worktree & branch AND Ticket worktree cleaned up;
        # approved Ticket branch preserved locally!
        self.assertFalse(reflect_wt.exists())
        self.assertFalse((repo.repo_root / ".aegis" / "worktrees" / "rfab--01-approved").exists())
        self.assertNotIn(reflect_branch, repo.list_branches())
        self.assertIn("aegis/rfab--01-approved", repo.list_branches())

        # Approved Ticket MUST remain ready_for_human_merge (NOT escalated!)
        rec = repo.read_run_record("rfab--01-approved")
        self.assertEqual(rec["final_status"], "ready_for_human_merge")
        self.assertIsNone(rec["escalation_reason"])
        self.assertEqual(rec["reflect"]["status"], "warning")
        self.assertEqual(rec["reflect"]["error"], REASON_ABORTED_BY_USER)

        state = repo.read_state()
        self.assertEqual(state["tickets"]["rfab/01-approved"]["status"], "ready_for_human_merge")

    def test_post_approve_dead_pid_crash_recovery_cleans_reflect_and_unmatched_branches(self) -> None:
        # Sub-case A: Lock records reflect_worktree_path + reflect_branch + leftover Ticket worktree
        repo_a = TempHarnessRepo(with_origin=False)
        self.addCleanup(repo_a.cleanup)
        repo_a.write_config({"provider": "local_markdown"})
        repo_a.write_file("docs/spec.md", "# Spec\n", commit=True)

        ws_a = WorkspaceManager(repo_a.repo_root)
        slug_a = "crash--01-recorded"
        tid_a = "crash/01-recorded"
        ticket_wt_a = ws_a.create_worktree(slug_a, f"aegis/{slug_a}", "main")
        (ticket_wt_a / "ok.py").write_text("OK = 1\n", encoding="utf-8")
        head_sha_a = ws_a.stage_and_commit(ticket_wt_a, "feat: approved")

        reflect_branch_a = f"aegis/reflect-{slug_a}-20261214-090000"
        reflect_wt_a = ws_a.create_worktree(f"reflect-{slug_a}", reflect_branch_a, "main")

        dead_pid = _find_dead_pid()
        now = utc_now_iso()
        ws_a.acquire_ticket_lock(
            LockInfo(
                pid=dead_pid,
                ticket_id=tid_a,
                slug=slug_a,
                stage="reflect",
                attempt=1,
                started_at=now,
                heartbeat_at=now,
                worktree_path=f".aegis/worktrees/{slug_a}",
                branch=f"aegis/{slug_a}",
                reflect_worktree_path=f".aegis/worktrees/reflect-{slug_a}",
                reflect_branch=reflect_branch_a,
            )
        )
        ws_a.write_run_record(
            RunRecord(
                ticket_id=tid_a,
                slug=slug_a,
                provider="local_markdown",
                spec="docs/spec.md",
                branch=f"aegis/{slug_a}",
                final_status="ready_for_human_merge",
                started_at=now,
                reflect=ReflectRecord(status="pending"),
            )
        )
        ws_a.upsert_ticket_state(
            tid_a,
            slug=slug_a,
            status="ready_for_human_merge",
            branch=f"aegis/{slug_a}",
            head_sha=head_sha_a,
        )

        rc_a = run_cli(
            ["run"],
            repo_root=repo_a.repo_root,
            command_runner=ScriptedCommandRunner(),
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(rc_a, EXIT_OK)
        self.assertFalse(ws_a.lock_path(slug_a).exists())
        self.assertFalse(reflect_wt_a.exists())
        self.assertFalse(ticket_wt_a.exists())
        self.assertNotIn(reflect_branch_a, repo_a.list_branches())
        self.assertIn(f"aegis/{slug_a}", repo_a.list_branches())
        rec_a = repo_a.read_run_record(slug_a)
        self.assertEqual(rec_a["final_status"], "ready_for_human_merge")
        self.assertIsNone(rec_a["escalation_reason"])
        self.assertEqual(rec_a["reflect"]["status"], "warning")
        self.assertEqual(rec_a["reflect"]["error"], "watcher_crashed_during_reflect")

        # Sub-case B: Lock has stage="reflect" with reflect_branch=None, leaving an orphan
        # unmatched `aegis/reflect-<slug>-*` branch alongside an earlier preserved branch in state.json
        repo_b = TempHarnessRepo(with_origin=False)
        self.addCleanup(repo_b.cleanup)
        repo_b.write_config({"provider": "local_markdown"})
        repo_b.write_file("docs/spec.md", "# Spec\n", commit=True)

        ws_b = WorkspaceManager(repo_b.repo_root)
        slug_b = "crash--02-orphan"
        tid_b = "crash/02-orphan"
        preserved_old_branch = f"aegis/reflect-{slug_b}-20261214-080000"
        orphan_crashed_branch = f"aegis/reflect-{slug_b}-20261214-090500"
        run_git(repo_b.repo_root, "branch", preserved_old_branch)
        run_git(repo_b.repo_root, "branch", orphan_crashed_branch)

        ws_b.acquire_ticket_lock(
            LockInfo(
                pid=dead_pid,
                ticket_id=tid_b,
                slug=slug_b,
                stage="reflect",
                attempt=1,
                started_at=now,
                heartbeat_at=now,
                worktree_path=f".aegis/worktrees/{slug_b}",
                branch=f"aegis/{slug_b}",
                reflect_worktree_path=None,
                reflect_branch=None,
            )
        )
        ws_b.write_run_record(
            RunRecord(
                ticket_id=tid_b,
                slug=slug_b,
                provider="local_markdown",
                spec="docs/spec.md",
                branch=f"aegis/{slug_b}",
                final_status="ready_for_human_merge",
                started_at=now,
                reflect=ReflectRecord(status="pending"),
            )
        )
        ws_b.upsert_ticket_state(
            tid_b,
            slug=slug_b,
            status="ready_for_human_merge",
            branch=f"aegis/{slug_b}",
            reflect_branch=preserved_old_branch,
        )

        rc_b = run_cli(
            ["run"],
            repo_root=repo_b.repo_root,
            command_runner=ScriptedCommandRunner(),
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(rc_b, EXIT_OK)
        self.assertFalse(ws_b.lock_path(slug_b).exists())
        branches_b = repo_b.list_branches()
        self.assertNotIn(orphan_crashed_branch, branches_b)
        self.assertIn(preserved_old_branch, branches_b)
        rec_b = repo_b.read_run_record(slug_b)
        self.assertEqual(rec_b["final_status"], "ready_for_human_merge")
        self.assertEqual(rec_b["reflect"]["status"], "warning")
        self.assertEqual(rec_b["reflect"]["error"], "watcher_crashed_during_reflect")


if __name__ == "__main__":
    unittest.main()
