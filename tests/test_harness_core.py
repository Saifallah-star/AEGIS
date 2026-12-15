"""End-to-end and seam tests for AEGIS Automation Harness Core (#6)."""

from __future__ import annotations

import io
import os
from pathlib import Path
import subprocess
import sys
import unittest

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from tests.harness_test_helpers import (  # noqa: E402
    ScriptedCommandRunner,
    TempHarnessRepo,
    make_agy_success_stdout,
    make_agy_timeout_stdout,
    run_git,
)


class TestConfigAndPreflight(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_repo = TempHarnessRepo(with_origin=False)

    def tearDown(self) -> None:
        self.temp_repo.cleanup()

    def test_missing_config_fails_fast_with_exit_1(self) -> None:
        from aegis_harness.cli import run_cli

        err = io.StringIO()
        code = run_cli(
            ["run", "--ticket", "feat/01-init"],
            repo_root=self.temp_repo.repo_root,
            command_runner=ScriptedCommandRunner(),
            stderr=err,
        )
        self.assertEqual(code, 1)
        self.assertIn("harness.json", err.getvalue().lower())

    def test_invalid_timeout_and_numeric_config_fail_fast(self) -> None:
        from aegis_harness.cli import run_cli

        bad_cases = [
            {"provider": "gitlab"},
            {"timeouts": {"execute": "0s"}},
            {"timeouts": {"quality": "10d"}},
            {"retry_budget": -1},
            {"retry_budget": True},
            {"max_parallel_worktrees": 0},
            {"allow_network_in_execute": "yes"},
            {"provider": "github", "maintainers": []},
        ]
        for overrides in bad_cases:
            with self.subTest(overrides=overrides):
                self.temp_repo.write_config(overrides)
                err = io.StringIO()
                code = run_cli(
                    ["run", "--ticket", "feat/01-init"],
                    repo_root=self.temp_repo.repo_root,
                    command_runner=ScriptedCommandRunner(),
                    stderr=err,
                )
                self.assertEqual(code, 1, f"Expected exit 1 for {overrides}, stderr={err.getvalue()}")

    def test_missing_git_identity_fails_preflight_with_exit_1(self) -> None:
        from aegis_harness.cli import run_cli

        no_id_repo = TempHarnessRepo(with_origin=False, configure_git_identity=False)
        try:
            no_id_repo.write_config()
            # Ensure global git config does not supply an identity during this test
            env_backup = {k: os.environ.get(k) for k in ("GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "HOME")}
            empty_home = no_id_repo._root_tmp / "empty-home"
            empty_home.mkdir(exist_ok=True)
            os.environ["GIT_CONFIG_GLOBAL"] = str(empty_home / ".gitconfig")
            os.environ["GIT_CONFIG_SYSTEM"] = "/dev/null"
            os.environ["HOME"] = str(empty_home)
            try:
                err = io.StringIO()
                code = run_cli(
                    ["run", "--ticket", "feat/01-init"],
                    repo_root=no_id_repo.repo_root,
                    command_runner=ScriptedCommandRunner(),
                    stderr=err,
                )
                self.assertEqual(code, 1)
                self.assertIn("user.name", err.getvalue().lower())
            finally:
                for k, v in env_backup.items():
                    if v is None:
                        os.environ.pop(k, None)
                    else:
                        os.environ[k] = v
        finally:
            no_id_repo.cleanup()

    def test_executable_launcher_script_runs_and_returns_exit_1_on_missing_config(self) -> None:
        launcher = REPO_ROOT / "scripts" / "aegis-harness"
        self.assertTrue(launcher.is_file(), "scripts/aegis-harness must exist")
        self.assertTrue(os.access(launcher, os.X_OK), "scripts/aegis-harness must be executable")
        proc = subprocess.run(
            [str(launcher), "run", "--ticket", "feat/01-init"],
            cwd=str(self.temp_repo.repo_root),
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 1)

    def test_missing_git_and_gh_binaries_fail_preflight_cleanly_with_exit_1(self) -> None:
        from unittest import mock
        from aegis_harness.cli import run_cli
        from aegis_harness.runner import SubprocessCommandRunner
        from aegis_harness.workspace import HostCommandError, WorkspaceManager

        self.temp_repo.write_config()
        ws = WorkspaceManager(self.temp_repo.repo_root)

        # 1. Missing `git` binary in check_git_identity -> clean CLI exit 1 (no traceback)
        with mock.patch(
            "aegis_harness.config.subprocess.run",
            side_effect=FileNotFoundError(2, "No such file or directory", "git"),
        ):
            err = io.StringIO()
            code = run_cli(
                ["run", "--ticket", "feat/01-init"],
                repo_root=self.temp_repo.repo_root,
                command_runner=ScriptedCommandRunner(),
                stderr=err,
            )
            self.assertEqual(code, 1)
            self.assertIn("git", err.getvalue().lower())

        # 2. Missing `git` binary in WorkspaceManager.run_git -> HostCommandError or rc=127
        with mock.patch(
            "aegis_harness.workspace.subprocess.run",
            side_effect=FileNotFoundError(2, "No such file or directory", "git"),
        ):
            res_unchecked = ws.run_git(["status"], check=False)
            self.assertEqual(res_unchecked.returncode, 127)
            self.assertIn("git", res_unchecked.stderr.lower())
            with self.assertRaises(HostCommandError) as ctx:
                ws.run_git(["status"], check=True)
            self.assertEqual(ctx.exception.returncode, 127)

        # 3. Missing `gh` binary at GitHub preflight via real SubprocessCommandRunner -> exit 1
        gh_repo = TempHarnessRepo(with_origin=True)
        try:
            gh_repo.write_config({"provider": "github", "maintainers": ["alice"]})
            real_popen = subprocess.Popen

            def _popen_missing_gh(cmd, *args, **kwargs):
                if isinstance(cmd, (list, tuple)) and cmd and cmd[0] == "gh":
                    raise FileNotFoundError(2, "No such file or directory", "gh")
                return real_popen(cmd, *args, **kwargs)

            with mock.patch("aegis_harness.runner.subprocess.Popen", side_effect=_popen_missing_gh):
                err = io.StringIO()
                code = run_cli(
                    ["run"],
                    repo_root=gh_repo.repo_root,
                    command_runner=SubprocessCommandRunner(),
                    stderr=err,
                )
                self.assertEqual(code, 1)
                self.assertIn("gh", err.getvalue().lower())
        finally:
            gh_repo.cleanup()


class TestSchemaValidatorAndStageRunner(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_repo = TempHarnessRepo(with_origin=False)

    def tearDown(self) -> None:
        self.temp_repo.cleanup()

    def test_schema_validator_handles_union_types_and_rejects_bool_as_integer(self) -> None:
        from aegis_harness.schema_validator import load_schema, validate_against_schema
        from aegis_harness.stage_runner import get_schema_path

        exec_schema = load_schema(get_schema_path("execute"))
        qual_schema = load_schema(get_schema_path("quality"))
        refl_schema = load_schema(get_schema_path("reflect"))

        # Blocked execute with null commit_message and tests_command is valid
        self.assertEqual(
            validate_against_schema(
                {
                    "status": "blocked",
                    "commit_message": None,
                    "tests_command": None,
                    "tests_passed": False,
                    "summary": "Blocked on missing fixture.",
                },
                exec_schema,
            ),
            [],
        )
        # Extra field rejected (additionalProperties: false)
        errs = validate_against_schema(
            {
                "status": "completed",
                "commit_message": "feat: x",
                "tests_command": "pytest",
                "tests_passed": True,
                "summary": "Done",
                "extra": 1,
            },
            exec_schema,
        )
        self.assertTrue(errs)

        # CRITICAL: bool MUST be rejected for integer `blocking_count`
        bool_errs = validate_against_schema(
            {
                "verdict": "APPROVE",
                "review_path": "docs/reviews/r.md",
                "blocking_count": False,
                "summary": "Looks good",
            },
            qual_schema,
        )
        self.assertTrue(bool_errs, "bool False must be rejected as integer")

        bool_errs_true = validate_against_schema(
            {
                "verdict": "REQUEST_CHANGES",
                "review_path": "docs/reviews/r.md",
                "blocking_count": True,
                "summary": "Has issue",
            },
            qual_schema,
        )
        self.assertTrue(bool_errs_true, "bool True must be rejected as integer")

        # Reflect array items minLength validation
        refl_errs = validate_against_schema(
            {
                "changes_proposed": True,
                "commit_message": "chore: update rule",
                "files_changed": [""],
                "summary": "Updated rule",
            },
            refl_schema,
        )
        self.assertTrue(refl_errs)

    def test_stage_runner_flags_sandbox_and_timeout_classifications(self) -> None:
        from aegis_harness.models import (
            CommandResult,
            REASON_INVALID_STAGE_OUTPUT,
            REASON_STAGE_TIMEOUT,
        )
        from aegis_harness.stage_runner import FORBIDDEN_AGY_FLAGS, StageRunner

        runner = ScriptedCommandRunner(
            handlers=[
                # 1. Success execute (sandboxed=False allowed for execute)
                lambda argv, cwd, timeout: CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "status": "completed",
                            "commit_message": "feat: add feature",
                            "tests_command": "python3 -m unittest",
                            "tests_passed": True,
                            "summary": "Implemented feature",
                        },
                        conversation_id="exec-conv-1",
                        duration_seconds=4.2,
                        num_turns=3,
                    ),
                    stderr="",
                ),
                # 2. Timeout via finished_reason == "print_timeout"
                lambda argv, cwd, timeout: CommandResult(
                    returncode=3,
                    stdout=make_agy_timeout_stdout(conversation_id="to-1"),
                    stderr="",
                ),
                # 3. Timeout via exit code 3 + stderr print_timeout
                lambda argv, cwd, timeout: CommandResult(
                    returncode=3,
                    stdout="not-json",
                    stderr="Error: print_timeout exceeded",
                ),
                # 4. Timeout via host watchdog
                lambda argv, cwd, timeout: CommandResult(
                    returncode=-15,
                    stdout="",
                    stderr="",
                    timed_out=True,
                ),
                # 5. Invalid: fields at top-level instead of structured_output
                lambda argv, cwd, timeout: CommandResult(
                    returncode=0,
                    stdout=(
                        '{"conversation_id":"c5","status":"SUCCESS","verdict":"APPROVE",'
                        '"review_path":"docs/reviews/a.md","blocking_count":0,"summary":"ok"}'
                    ),
                    stderr="",
                ),
            ]
        )
        stage_runner = StageRunner(runner)

        # Prompt beginning with '-' must be safely passed via --prompt=<text>
        out1 = stage_runner.run_stage(
            stage="execute",
            worktree_path=self.temp_repo.repo_root,
            prompt="- leading dash prompt",
            timeout_str="60s",
            sandboxed=False,
        )
        self.assertTrue(out1.ok)
        self.assertEqual(out1.conversation_id, "exec-conv-1")
        self.assertEqual(out1.duration_seconds, 4.2)
        self.assertEqual(out1.num_turns, 3)
        argv1 = runner.calls[0]["argv"]
        self.assertNotIn("--sandbox", argv1)
        self.assertIn("--mode", argv1)
        self.assertIn("--prompt=- leading dash prompt", argv1)
        for forbidden in FORBIDDEN_AGY_FLAGS:
            self.assertNotIn(forbidden, argv1)
        # Host watchdog timeout is stage_timeout_seconds + 30s
        self.assertEqual(runner.calls[0]["timeout"], 90.0)

        # Quality/Reflect MUST reject sandboxed=False
        with self.assertRaises(ValueError):
            stage_runner.run_stage(
                stage="quality",
                worktree_path=self.temp_repo.repo_root,
                prompt="review",
                timeout_str="60s",
                sandboxed=False,
            )

        out2 = stage_runner.run_stage(
            stage="quality",
            worktree_path=self.temp_repo.repo_root,
            prompt="review",
            timeout_str="60s",
            sandboxed=True,
        )
        self.assertFalse(out2.ok)
        self.assertEqual(out2.classification, REASON_STAGE_TIMEOUT)
        self.assertIn("--sandbox", runner.calls[1]["argv"])

        out3 = stage_runner.run_stage(
            stage="quality",
            worktree_path=self.temp_repo.repo_root,
            prompt="review",
            timeout_str="60s",
            sandboxed=True,
        )
        self.assertEqual(out3.classification, REASON_STAGE_TIMEOUT)

        out4 = stage_runner.run_stage(
            stage="quality",
            worktree_path=self.temp_repo.repo_root,
            prompt="review",
            timeout_str="60s",
            sandboxed=True,
        )
        self.assertEqual(out4.classification, REASON_STAGE_TIMEOUT)

        out5 = stage_runner.run_stage(
            stage="quality",
            worktree_path=self.temp_repo.repo_root,
            prompt="review",
            timeout_str="60s",
            sandboxed=True,
        )
        self.assertFalse(out5.ok)
        self.assertEqual(out5.classification, REASON_INVALID_STAGE_OUTPUT)


class TestWorkspaceAndLocalMarkdownProvider(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_repo = TempHarnessRepo(with_origin=False)
        self.temp_repo.write_config()

    def tearDown(self) -> None:
        self.temp_repo.cleanup()

    def test_discovery_spec_containment_and_blocked_by_gates(self) -> None:
        from aegis_harness.config import load_config
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider
        from aegis_harness.workspace import WorkspaceManager

        # Untracked sibling spec under .scratch/alpha/spec.md
        self.temp_repo.write_file(".scratch/alpha/spec.md", "# Alpha Spec\n", commit=False)
        # External file outside repo for symlink / traversal escape tests
        outside_file = self.temp_repo._root_tmp / "outside-spec.md"
        outside_file.write_text("# Secret Outside Spec\n", encoding="utf-8")
        symlink_spec = self.temp_repo.repo_root / "docs" / "escaped-spec.md"
        symlink_spec.parent.mkdir(parents=True, exist_ok=True)
        os.symlink(outside_file, symlink_spec)

        # 01: ready, uses sibling spec fallback, unblocked ("None (can start immediately)")
        self.temp_repo.add_local_ticket(
            "alpha",
            "01-first.md",
            title="First Ticket",
            blocked_by="None (can start immediately)",
        )
        # 02: blocked by 01 (unsatisfied)
        self.temp_repo.add_local_ticket(
            "alpha",
            "02-second.md",
            title="Second Ticket",
            blocked_by="01",
        )
        # 03: blocked by nonexistent 99 -> must fail closed
        self.temp_repo.add_local_ticket(
            "alpha",
            "03-nonexistent-blocker.md",
            title="Bad Blocker Ticket",
            blocked_by="99",
        )
        # 04: path traversal spec -> must be rejected
        self.temp_repo.add_local_ticket(
            "alpha",
            "04-traversal.md",
            title="Traversal Spec",
            spec="../outside-spec.md",
        )
        # 05: symlink escape spec -> must be rejected
        self.temp_repo.add_local_ticket(
            "alpha",
            "05-symlink.md",
            title="Symlink Spec",
            spec="docs/escaped-spec.md",
        )
        # 06: blocked by 07 which has markdown Status: done -> ready!
        self.temp_repo.add_local_ticket(
            "alpha",
            "06-unblocked-by-md-done.md",
            title="Sixth Ticket",
            blocked_by="07",
        )
        # 07: already done in markdown
        self.temp_repo.add_local_ticket(
            "alpha",
            "07-already-done.md",
            title="Seventh Ticket",
            labels="ready-for-agent",
            status="done",
        )
        # 08: .git/config spec -> must be rejected
        self.temp_repo.add_local_ticket(
            "alpha",
            "08-dotgit-spec.md",
            title="DotGit Spec",
            spec=".git/config",
        )
        # 09: directory (git tree object, non-blob) spec -> must be rejected
        self.temp_repo.write_file("docs/designs/real.md", "# Real Spec\n", commit=True)
        self.temp_repo.add_local_ticket(
            "alpha",
            "09-dir-tree-spec.md",
            title="Directory Tree Spec",
            spec="docs/designs",
        )

        config = load_config(self.temp_repo.repo_root)
        ws = WorkspaceManager(self.temp_repo.repo_root)
        self.assertTrue(ws.file_exists_at_ref("main", "docs/designs/real.md"))
        self.assertFalse(ws.file_exists_at_ref("main", "docs/designs"))
        provider = LocalMarkdownProvider(config=config, workspace=ws)
        base_ref = ws.resolve_base_ref(config.base_branch)
        self.assertEqual(base_ref, "main")

        ready = provider.list_ready_tickets(base_ref)
        self.assertEqual(
            [t.ticket_id for t in ready],
            ["alpha/01-first", "alpha/06-unblocked-by-md-done"],
        )
        self.assertEqual(ready[0].slug, "alpha--01-first")
        self.assertEqual(ready[0].branch, "aegis/alpha--01-first")
        self.assertEqual(ready[0].spec_path, ".scratch/alpha/spec.md")
        self.assertTrue(ready[0].spec_is_untracked)

    def test_auto_completion_reconciliation_unblocks_downstream_ticket(self) -> None:
        from aegis_harness.config import load_config
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider
        from aegis_harness.workspace import WorkspaceManager

        self.temp_repo.write_file(".scratch/beta/spec.md", "# Beta Spec\n", commit=True)
        self.temp_repo.add_local_ticket("beta", "01-upstream.md", title="Upstream")
        self.temp_repo.add_local_ticket("beta", "02-downstream.md", title="Downstream", blocked_by="01")

        config = load_config(self.temp_repo.repo_root)
        ws = WorkspaceManager(self.temp_repo.repo_root)
        provider = LocalMarkdownProvider(config=config, workspace=ws)
        base_ref = ws.resolve_base_ref(config.base_branch)

        # Create a real ticket branch with a commit and mark ready_for_human_merge in state.json
        wt = ws.create_worktree("beta--01-upstream", "aegis/beta--01-upstream", base_ref)
        (wt / "feature.py").write_text("x = 1\n", encoding="utf-8")
        head_sha = ws.stage_and_commit(wt, "feat: upstream")
        ws.remove_worktree(wt)

        tickets_initial = provider.list_ready_tickets(base_ref)
        self.assertEqual([t.ticket_id for t in tickets_initial], ["beta/01-upstream"])
        provider.mark_ready_for_human(
            ticket=tickets_initial[0],
            pr_ref=None,
            branch="aegis/beta--01-upstream",
            head_sha=head_sha,
            review_path="docs/reviews/r.md",
            attempt=1,
            max_attempts=3,
            summary="Approved",
        )

        # Before merge: 02 is STILL blocked
        self.assertEqual(provider.list_ready_tickets(base_ref), [])

        # Human merges branch into main
        self.temp_repo.merge_branch_to_base("aegis/beta--01-upstream")

        # Next poll reconciles 01 -> completed and unblocks 02!
        ready_after = provider.list_ready_tickets(base_ref)
        self.assertEqual([t.ticket_id for t in ready_after], ["beta/02-downstream"])
        state = self.temp_repo.read_state()
        self.assertEqual(state["tickets"]["beta/01-upstream"]["status"], "completed")
        self.assertIsNotNone(state["tickets"]["beta/01-upstream"]["completed_at"])

    def test_locks_flock_state_concurrency_and_run_record_archiving(self) -> None:
        from concurrent.futures import ThreadPoolExecutor
        from aegis_harness.models import LockInfo, RunRecord, utc_now_iso
        from aegis_harness.workspace import LockAlreadyHeldError, WorkspaceManager

        ws = WorkspaceManager(self.temp_repo.repo_root)

        # Atomic lock acquisition prevents duplicates
        now = utc_now_iso()
        info = LockInfo(
            pid=os.getpid(),
            ticket_id="feat/01-lock",
            slug="feat--01-lock",
            stage="execute",
            attempt=1,
            started_at=now,
            heartbeat_at=now,
        )
        ws.acquire_ticket_lock(info)
        with self.assertRaises(LockAlreadyHeldError):
            ws.acquire_ticket_lock(info)
        ws.release_ticket_lock("feat--01-lock")
        # Re-acquiring succeeds after release
        ws.acquire_ticket_lock(info)
        ws.release_ticket_lock("feat--01-lock")

        # Concurrent state updates under fcntl.flock lose zero updates
        def writer(idx: int) -> None:
            ws.upsert_ticket_state(f"t/{idx}", slug=f"t--{idx}", status="in_progress")

        with ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(writer, range(20)))
        state = self.temp_repo.read_state()
        self.assertEqual(len(state["tickets"]), 20)

        # Run record archiving never overwrites prior records
        rec1 = RunRecord(
            ticket_id="feat/01-lock",
            slug="feat--01-lock",
            provider="local_markdown",
            spec=".scratch/feat/spec.md",
            branch="aegis/feat--01-lock",
            final_status="escalated",
        )
        ws.write_run_record(rec1)
        archived = ws.archive_run_record("feat--01-lock")
        self.assertIsNotNone(archived)
        self.assertTrue(archived.is_file())
        self.assertFalse(ws.run_record_path("feat--01-lock").exists())

    def test_online_repo_resolves_origin_base_ref(self) -> None:
        from aegis_harness.workspace import WorkspaceManager

        online = TempHarnessRepo(with_origin=True)
        try:
            ws = WorkspaceManager(online.repo_root)
            self.assertEqual(ws.resolve_base_ref("main"), "origin/main")
        finally:
            online.cleanup()


def _make_execute_handler(
    *,
    rel_file: str,
    content: str,
    commit_message: str = "feat: implement slice",
    tests_command: str = "python3 -m unittest",
    tests_passed: bool = True,
    status: str = "completed",
    summary: str = "Implemented slice with tests.",
    conversation_id: str = "exec-conv-1",
    extra_action=None,
):
    from aegis_harness.models import CommandResult

    def _handler(argv, cwd, timeout):
        if extra_action is not None:
            extra_action(argv, cwd)
        if rel_file:
            target = cwd / rel_file
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
        return CommandResult(
            returncode=0,
            stdout=make_agy_success_stdout(
                {
                    "status": status,
                    "commit_message": commit_message,
                    "tests_command": tests_command,
                    "tests_passed": tests_passed,
                    "summary": summary,
                },
                conversation_id=conversation_id,
            ),
            stderr="",
        )

    return _handler


def _make_quality_handler(
    *,
    review_path: str,
    verdict: str = "APPROVE",
    blocking_count: int = 0,
    summary: str = "All checks passed.",
    conversation_id: str = "qual-conv-1",
    review_content: str = "# Code Review\n\nLooks clean.\n",
    write_review: bool = True,
    extra_action=None,
):
    from aegis_harness.models import CommandResult

    def _handler(argv, cwd, timeout):
        if extra_action is not None:
            extra_action(argv, cwd)
        if write_review:
            target = cwd / review_path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(review_content, encoding="utf-8")
        return CommandResult(
            returncode=0,
            stdout=make_agy_success_stdout(
                {
                    "verdict": verdict,
                    "review_path": review_path,
                    "blocking_count": blocking_count,
                    "summary": summary,
                },
                conversation_id=conversation_id,
            ),
            stderr="",
        )

    return _handler


def _make_reflect_noop_handler(conversation_id: str = "refl-conv-1"):
    from aegis_harness.models import CommandResult

    def _handler(argv, cwd, timeout):
        return CommandResult(
            returncode=0,
            stdout=make_agy_success_stdout(
                {
                    "changes_proposed": False,
                    "commit_message": None,
                    "files_changed": [],
                    "summary": "no changes proposed",
                },
                conversation_id=conversation_id,
            ),
            stderr="",
        )

    return _handler


class TestCoreEndToEndLifecycle(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_repo = TempHarnessRepo(with_origin=False)
        self.temp_repo.write_config()

    def tearDown(self) -> None:
        self.temp_repo.cleanup()

    def test_happy_path_offline_with_untracked_spec_and_readonly_scratch(self) -> None:
        from aegis_harness.cli import run_cli

        self.temp_repo.write_file(".scratch/demo/spec.md", "# Untracked Demo Spec\n", commit=False)
        ticket_file = self.temp_repo.add_local_ticket(
            "demo",
            "01-widget.md",
            title="Build Widget",
            body="Create widget.py",
        )
        original_ticket_bytes = ticket_file.read_bytes()

        saw_staged_spec = {"execute": False, "quality": False}

        def check_spec_execute(argv, cwd):
            staged = cwd / ".aegis" / "ticket-context" / "spec.md"
            saw_staged_spec["execute"] = staged.is_file() and "Untracked Demo Spec" in staged.read_text()

        def check_spec_quality(argv, cwd):
            staged = cwd / ".aegis" / "ticket-context" / "spec.md"
            saw_staged_spec["quality"] = staged.is_file() and "Untracked Demo Spec" in staged.read_text()

        review_rel = "docs/reviews/2026-12-14_demo--01-widget_attempt-1_review.md"
        runner = ScriptedCommandRunner(
            handlers=[
                _make_execute_handler(
                    rel_file="widget.py",
                    content="def widget():\n    return 42\n",
                    commit_message="feat(widget): add widget module",
                    conversation_id="exec-1",
                    extra_action=check_spec_execute,
                ),
                _make_quality_handler(
                    review_path=review_rel,
                    verdict="APPROVE",
                    blocking_count=0,
                    conversation_id="qual-1",
                    extra_action=check_spec_quality,
                ),
                _make_reflect_noop_handler(conversation_id="refl-1"),
            ]
        )

        out = io.StringIO()
        err = io.StringIO()
        code = run_cli(
            ["run", "--ticket", "demo/01-widget"],
            repo_root=self.temp_repo.repo_root,
            command_runner=runner,
            stdout=out,
            stderr=err,
        )
        self.assertEqual(code, 0, f"stderr={err.getvalue()}")
        self.assertTrue(saw_staged_spec["execute"])
        self.assertTrue(saw_staged_spec["quality"])

        # Local Markdown preserves local branch, removes worktree & lock, leaves .scratch untouched
        self.assertIn("aegis/demo--01-widget", self.temp_repo.list_branches())
        self.assertFalse((self.temp_repo.repo_root / ".aegis" / "worktrees" / "demo--01-widget").exists())
        self.assertFalse((self.temp_repo.repo_root / ".aegis" / "locks" / "demo--01-widget.lock").exists())
        self.assertEqual(ticket_file.read_bytes(), original_ticket_bytes)

        # Verify real host commits on ticket branch (review commit on top of execute commit)
        subjects = self.temp_repo.git_log_subjects("aegis/demo--01-widget")
        self.assertEqual(subjects[0], "docs(review): demo--01-widget attempt 1")
        self.assertEqual(subjects[1], "feat(widget): add widget module")

        # Verify state.json and Run Record
        state = self.temp_repo.read_state()
        entry = state["tickets"]["demo/01-widget"]
        self.assertEqual(entry["status"], "ready_for_human_merge")
        self.assertEqual(entry["branch"], "aegis/demo--01-widget")
        self.assertEqual(len(entry["head_sha"]), 40)

        record = self.temp_repo.read_run_record("demo--01-widget")
        self.assertEqual(record["final_status"], "ready_for_human_merge")
        self.assertIsNone(record["escalation_reason"])
        self.assertIsNone(record["preserved_worktree"])
        self.assertEqual(len(record["attempts"]), 1)
        self.assertEqual(record["attempts"][0]["execute"]["conversation_id"], "exec-1")
        self.assertEqual(record["attempts"][0]["quality"]["conversation_id"], "qual-1")
        self.assertEqual(record["attempts"][0]["quality"]["review_path"], review_rel)
        self.assertEqual(record["reflect"]["status"], "completed")
        self.assertEqual(record["reflect"]["summary"], "no changes proposed")

        # Never called gh; 3 agy invocations (execute, quality, reflect)
        self.assertEqual(len(runner.calls), 3)
        self.assertTrue(all(call["argv"][0] == "agy" for call in runner.calls))

    def test_happy_path_local_markdown_with_origin_remote_never_pushes(self) -> None:
        from aegis_harness.cli import run_cli

        online = TempHarnessRepo(with_origin=True)
        try:
            online.write_config()
            online.write_file(".scratch/online/spec.md", "# Spec\n", commit=True)
            online.add_local_ticket("online", "01-sync.md", title="Sync Test")

            review_rel = "docs/reviews/2026-12-14_online--01-sync_attempt-1_review.md"
            runner = ScriptedCommandRunner(
                handlers=[
                    _make_execute_handler(rel_file="sync.py", content="OK = True\n", conversation_id="e1"),
                    _make_quality_handler(review_path=review_rel, conversation_id="q1"),
                    _make_reflect_noop_handler(conversation_id="r1"),
                ]
            )
            code = run_cli(
                ["run", "--ticket", "online/01-sync"],
                repo_root=online.repo_root,
                command_runner=runner,
                stdout=io.StringIO(),
                stderr=io.StringIO(),
            )
            self.assertEqual(code, 0)
            self.assertIn("aegis/online--01-sync", online.list_branches())
            # Bare origin must NOT have the local_markdown branch pushed
            remote_heads = run_git(online.origin_dir, "branch", "--format=%(refname:short)").stdout.splitlines()
            self.assertNotIn("aegis/online--01-sync", remote_heads)
        finally:
            online.cleanup()

    def test_missing_ticket_id_returns_exit_1(self) -> None:
        from aegis_harness.cli import run_cli

        err = io.StringIO()
        code = run_cli(
            ["run", "--ticket", "nope/99-missing"],
            repo_root=self.temp_repo.repo_root,
            command_runner=ScriptedCommandRunner(),
            stderr=err,
        )
        self.assertEqual(code, 1)
        self.assertIn("nope/99-missing", err.getvalue())

    def test_bounded_retry_passes_prior_review_path_and_succeeds_on_attempt_2(self) -> None:
        from aegis_harness.cli import run_cli

        self.temp_repo.write_file(".scratch/retry/spec.md", "# Retry Spec\n", commit=True)
        self.temp_repo.add_local_ticket("retry", "01-fix.md", title="Fix Bug")

        rev1 = "docs/reviews/2026-12-14_retry--01-fix_attempt-1_review.md"
        rev2 = "docs/reviews/2026-12-14_retry--01-fix_attempt-2_review.md"
        runner = ScriptedCommandRunner(
            handlers=[
                _make_execute_handler(rel_file="app.py", content="v = 1\n", commit_message="feat: v1", conversation_id="e1"),
                _make_quality_handler(
                    review_path=rev1,
                    verdict="REQUEST_CHANGES",
                    blocking_count=2,
                    summary="Fix edge case in app.py",
                    conversation_id="q1",
                ),
                _make_execute_handler(rel_file="app.py", content="v = 2\n", commit_message="fix: address review", conversation_id="e2"),
                _make_quality_handler(
                    review_path=rev2,
                    verdict="APPROVE",
                    blocking_count=0,
                    summary="All findings fixed.",
                    conversation_id="q2",
                ),
                _make_reflect_noop_handler(conversation_id="r2"),
            ]
        )

        code = run_cli(
            ["run", "--ticket", "retry/01-fix"],
            repo_root=self.temp_repo.repo_root,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(code, 0)
        self.assertEqual(len(runner.calls), 5)
        # Attempt 2 Execute prompt MUST reference Attempt 1 review_path
        self.assertIn(rev1, runner.calls[2]["prompt"])
        record = self.temp_repo.read_run_record("retry--01-fix")
        self.assertEqual(record["final_status"], "ready_for_human_merge")
        self.assertEqual(len(record["attempts"]), 2)
        self.assertEqual(record["attempts"][0]["quality"]["verdict"], "REQUEST_CHANGES")
        self.assertEqual(record["attempts"][1]["quality"]["verdict"], "APPROVE")

        subjects = self.temp_repo.git_log_subjects("aegis/retry--01-fix")
        self.assertEqual(subjects[:4], [
            "docs(review): retry--01-fix attempt 2",
            "fix: address review",
            "docs(review): retry--01-fix attempt 1",
            "feat: v1",
        ])

    def test_retry_budget_exhausted_escalates_with_exit_2_and_preserves_worktree(self) -> None:
        from aegis_harness.cli import run_cli
        from aegis_harness.models import REASON_RETRY_BUDGET_EXHAUSTED

        self.temp_repo.write_config({"retry_budget": 2})  # 3 total attempts
        self.temp_repo.write_file(".scratch/exh/spec.md", "# Spec\n", commit=True)
        self.temp_repo.add_local_ticket("exh", "01-hard.md", title="Hard Ticket")

        handlers = []
        for k in (1, 2, 3):
            handlers.append(
                _make_execute_handler(
                    rel_file="work.py",
                    content=f"attempt = {k}\n",
                    commit_message=f"feat: attempt {k}",
                    conversation_id=f"exec-{k}",
                )
            )
            handlers.append(
                _make_quality_handler(
                    review_path=f"docs/reviews/2026-12-14_exh--01-hard_attempt-{k}_review.md",
                    verdict="REQUEST_CHANGES",
                    blocking_count=1,
                    summary=f"Still broken on attempt {k}",
                    conversation_id=f"qual-{k}",
                )
            )

        handlers.append(_make_reflect_noop_handler(conversation_id="refl-exh"))
        runner = ScriptedCommandRunner(handlers=handlers)
        code = run_cli(
            ["run", "--ticket", "exh/01-hard"],
            repo_root=self.temp_repo.repo_root,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(code, 2)
        self.assertEqual(len(runner.calls), 7)

        wt_dir = self.temp_repo.repo_root / ".aegis" / "worktrees" / "exh--01-hard"
        self.assertTrue(wt_dir.is_dir(), "Preserved worktree must remain on disk after escalation")
        self.assertFalse((self.temp_repo.repo_root / ".aegis" / "locks" / "exh--01-hard.lock").exists())

        state = self.temp_repo.read_state()
        self.assertEqual(state["tickets"]["exh/01-hard"]["status"], "escalated")
        self.assertEqual(state["tickets"]["exh/01-hard"]["escalation_reason"], REASON_RETRY_BUDGET_EXHAUSTED)

        record = self.temp_repo.read_run_record("exh--01-hard")
        self.assertEqual(record["final_status"], "escalated")
        self.assertEqual(record["escalation_reason"], REASON_RETRY_BUDGET_EXHAUSTED)
        self.assertEqual(record["preserved_worktree"], ".aegis/worktrees/exh--01-hard")
        self.assertEqual(len(record["attempts"]), 3)

    def test_end_to_end_merge_unblocks_downstream_ticket_via_cli(self) -> None:
        from aegis_harness.cli import run_cli

        self.temp_repo.write_file(".scratch/pipe/spec.md", "# Pipeline Spec\n", commit=True)
        self.temp_repo.add_local_ticket("pipe", "01-step-one.md", title="Step One")
        self.temp_repo.add_local_ticket("pipe", "02-step-two.md", title="Step Two", blocked_by="01")

        # Run ticket 01
        r1 = ScriptedCommandRunner(
            handlers=[
                _make_execute_handler(rel_file="step1.py", content="A = 1\n", conversation_id="e1"),
                _make_quality_handler(review_path="docs/reviews/2026-12-14_pipe--01-step-one_attempt-1_review.md", conversation_id="q1"),
                _make_reflect_noop_handler(conversation_id="r1"),
            ]
        )
        self.assertEqual(
            run_cli(["run", "--ticket", "pipe/01-step-one"], repo_root=self.temp_repo.repo_root, command_runner=r1, stdout=io.StringIO(), stderr=io.StringIO()),
            0,
        )

        # Ticket 02 is still blocked before human merge
        self.assertEqual(
            run_cli(["run", "--ticket", "pipe/02-step-two"], repo_root=self.temp_repo.repo_root, command_runner=ScriptedCommandRunner(), stdout=io.StringIO(), stderr=io.StringIO()),
            1,
        )

        # Human merges ticket 01 branch into main
        self.temp_repo.merge_branch_to_base("aegis/pipe--01-step-one")

        # Now ticket 02 runs and succeeds!
        r2 = ScriptedCommandRunner(
            handlers=[
                _make_execute_handler(rel_file="step2.py", content="B = 2\n", conversation_id="e2"),
                _make_quality_handler(review_path="docs/reviews/2026-12-14_pipe--02-step-two_attempt-1_review.md", conversation_id="q2"),
                _make_reflect_noop_handler(conversation_id="r2"),
            ]
        )
        self.assertEqual(
            run_cli(["run", "--ticket", "pipe/02-step-two"], repo_root=self.temp_repo.repo_root, command_runner=r2, stdout=io.StringIO(), stderr=io.StringIO()),
            0,
        )
        state = self.temp_repo.read_state()
        self.assertEqual(state["tickets"]["pipe/01-step-one"]["status"], "completed")
        self.assertEqual(state["tickets"]["pipe/02-step-two"]["status"], "ready_for_human_merge")

    def test_reflect_callback_seam_sees_held_lock_and_pre_reflect_run_record(self) -> None:
        from aegis_harness.cli import run_cli
        from aegis_harness.models import ReflectRecord
        from aegis_harness.workspace import WorkspaceManager

        self.temp_repo.write_file(".scratch/rfl/spec.md", "# Reflect Seam Spec\n", commit=True)
        self.temp_repo.add_local_ticket("rfl", "01-hook.md", title="Reflect Hook")

        observed = {}

        def _reflect_cb(ticket, record, run_record_path, base_ref, wt_path, review_paths):
            ws = WorkspaceManager(self.temp_repo.repo_root)
            lock = ws.read_ticket_lock(ticket.slug)
            on_disk = ws.read_run_record(ticket.slug)
            observed["lock_stage"] = lock.stage if lock else None
            observed["pre_final_status"] = on_disk["final_status"] if on_disk else None
            observed["pre_reflect_status"] = on_disk["reflect"]["status"] if on_disk else None
            observed["review_paths"] = list(review_paths)
            return ReflectRecord(
                status="completed",
                changes_proposed=False,
                summary="no changes proposed",
            )

        rev = "docs/reviews/2026-12-14_rfl--01-hook_attempt-1_review.md"
        runner = ScriptedCommandRunner(
            handlers=[
                _make_execute_handler(rel_file="hook.py", content="X = 1\n", conversation_id="eh1"),
                _make_quality_handler(review_path=rev, conversation_id="qh1"),
            ]
        )
        code = run_cli(
            ["run", "--ticket", "rfl/01-hook"],
            repo_root=self.temp_repo.repo_root,
            command_runner=runner,
            reflect_runner=_reflect_cb,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        self.assertEqual(code, 0)
        self.assertEqual(observed["lock_stage"], "reflect")
        self.assertEqual(observed["pre_final_status"], "ready_for_human_merge")
        self.assertEqual(observed["pre_reflect_status"], "pending")
        self.assertEqual(observed["review_paths"], [rev])
        final_rec = self.temp_repo.read_run_record("rfl--01-hook")
        self.assertEqual(final_rec["reflect"]["status"], "completed")
        self.assertEqual(final_rec["reflect"]["summary"], "no changes proposed")

    def test_lock_collision_does_not_archive_active_run_record(self) -> None:
        from aegis_harness.config import load_config
        from aegis_harness.models import LockInfo, ReadyTicket, RunRecord, utc_now_iso
        from aegis_harness.orchestrator import TicketLifecycleOrchestrator
        from aegis_harness.providers.local_markdown import LocalMarkdownProvider
        from aegis_harness.stage_runner import StageRunner
        from aegis_harness.workspace import LockAlreadyHeldError, WorkspaceManager

        ws = WorkspaceManager(self.temp_repo.repo_root)
        cfg = load_config(self.temp_repo.repo_root)
        provider = LocalMarkdownProvider(config=cfg, workspace=ws)
        stage_runner = StageRunner(ScriptedCommandRunner())
        orch = TicketLifecycleOrchestrator(
            config=cfg,
            provider=provider,
            workspace=ws,
            stage_runner=stage_runner,
        )

        slug = "race--01-item"
        now = utc_now_iso()
        active_record = RunRecord(
            ticket_id="race/01-item",
            slug=slug,
            provider="local_markdown",
            spec=".scratch/race/spec.md",
            branch=f"aegis/{slug}",
            final_status="ready_for_human_merge",
            started_at=now,
        )
        ws.write_run_record(active_record)
        ws.acquire_ticket_lock(
            LockInfo(
                pid=os.getpid(),
                ticket_id="race/01-item",
                slug=slug,
                stage="reflect",
                attempt=1,
                started_at=now,
                heartbeat_at=now,
                worktree_path=f".aegis/worktrees/{slug}",
                branch=f"aegis/{slug}",
            )
        )

        ticket = ReadyTicket(
            ticket_id="race/01-item",
            slug=slug,
            title="Race Item",
            body="Do work",
            spec_path=".scratch/race/spec.md",
            branch=f"aegis/{slug}",
            provider="local_markdown",
        )
        with self.assertRaises(LockAlreadyHeldError):
            orch.run_ticket(ticket, "main")

        # Active Run Record must remain untouched in place, with zero archived copies created
        self.assertTrue(ws.run_record_path(slug).is_file())
        preserved = ws.read_run_record(slug)
        self.assertIsNotNone(preserved)
        assert preserved is not None
        self.assertEqual(preserved["final_status"], "ready_for_human_merge")
        archived = list(ws.runs_dir.glob(f"{slug}.*.json"))
        self.assertEqual(archived, [])


class TestImmediateEscalationTriggers(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_repo = TempHarnessRepo(with_origin=False)
        self.temp_repo.write_config({"retry_budget": 2})
        self.temp_repo.write_file(".scratch/esc/spec.md", "# Escalation Spec\n", commit=True)

    def tearDown(self) -> None:
        self.temp_repo.cleanup()

    def _run_case(self, num: str, name: str, handlers) -> tuple[int, dict, list[dict]]:
        from aegis_harness.cli import run_cli
        from tests.harness_test_helpers import extract_schema_stage_from_argv

        ticket_id = f"esc/{num}-{name}"
        slug = f"esc--{num}-{name}"
        self.temp_repo.add_local_ticket("esc", f"{num}-{name}.md", title=f"Case {name}")

        reflect_fallback = _make_reflect_noop_handler(conversation_id=f"refl-{num}-{name}")

        def _fallback(argv, cwd, timeout):
            if extract_schema_stage_from_argv(argv) == "reflect":
                return reflect_fallback(argv, cwd, timeout)
            raise AssertionError(f"Unexpected non-reflect command invocation: {argv}")

        runner = ScriptedCommandRunner(handlers=handlers, fallback=_fallback)
        code = run_cli(
            ["run", "--ticket", ticket_id],
            repo_root=self.temp_repo.repo_root,
            command_runner=runner,
            stdout=io.StringIO(),
            stderr=io.StringIO(),
        )
        record = self.temp_repo.read_run_record(slug)
        # Lock must ALWAYS be removed after escalation
        self.assertFalse((self.temp_repo.repo_root / ".aegis" / "locks" / f"{slug}.lock").exists())
        non_reflect_calls = [c for c in runner.calls if c["stage"] != "reflect"]
        return code, record, non_reflect_calls

    def test_execute_blocked_with_null_commit_message_short_circuits_to_execute_failed(self) -> None:
        from aegis_harness.models import REASON_EXECUTE_FAILED

        code, record, calls = self._run_case(
            "01",
            "blocked",
            [
                _make_execute_handler(
                    rel_file="",  # zero file changes — must short-circuit BEFORE diff check
                    content="",
                    status="blocked",
                    commit_message=None,
                    tests_command=None,
                    tests_passed=False,
                    summary="Cannot proceed without schema fixture.",
                    conversation_id="e-blk",
                )
            ],
        )
        self.assertEqual(code, 2)
        self.assertEqual(len(calls), 1)
        self.assertEqual(record["escalation_reason"], REASON_EXECUTE_FAILED)

    def test_execute_tests_passed_false_escalates_execute_failed_zero_retries(self) -> None:
        from aegis_harness.models import REASON_EXECUTE_FAILED

        code, record, calls = self._run_case(
            "02",
            "tests-fail",
            [
                _make_execute_handler(
                    rel_file="broken.py",
                    content="x = 1/0\n",
                    status="completed",
                    tests_passed=False,
                    conversation_id="e-tf",
                )
            ],
        )
        self.assertEqual(code, 2)
        self.assertEqual(len(calls), 1)
        self.assertEqual(record["escalation_reason"], REASON_EXECUTE_FAILED)

    def test_stage_timeout_escalates_immediately_zero_retries(self) -> None:
        from aegis_harness.models import CommandResult, REASON_STAGE_TIMEOUT

        code, record, calls = self._run_case(
            "03",
            "timeout",
            [
                lambda argv, cwd, timeout: CommandResult(
                    returncode=3,
                    stdout=make_agy_timeout_stdout(conversation_id="to-exec"),
                    stderr="",
                )
            ],
        )
        self.assertEqual(code, 2)
        self.assertEqual(len(calls), 1)
        self.assertEqual(record["escalation_reason"], REASON_STAGE_TIMEOUT)

    def test_invalid_execute_outputs_escalate_immediately(self) -> None:
        from aegis_harness.models import CommandResult, REASON_INVALID_STAGE_OUTPUT

        # 1. Malformed JSON
        code, rec, calls = self._run_case(
            "04",
            "bad-json",
            [lambda argv, cwd, timeout: CommandResult(returncode=0, stdout="{not valid json", stderr="")],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 1, REASON_INVALID_STAGE_OUTPUT))

        # 2. No-op Execute on Attempt 1
        code, rec, calls = self._run_case(
            "05",
            "noop-k1",
            [_make_execute_handler(rel_file="", content="", conversation_id="e-noop1")],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 1, REASON_INVALID_STAGE_OUTPUT))

        # 3. No-op Execute on Attempt 2 (k >= 2)
        code, rec, calls = self._run_case(
            "06",
            "noop-k2",
            [
                _make_execute_handler(rel_file="a.py", content="a=1\n", conversation_id="e1"),
                _make_quality_handler(
                    review_path="docs/reviews/2026-12-14_esc--06-noop-k2_attempt-1_review.md",
                    verdict="REQUEST_CHANGES",
                    blocking_count=1,
                    conversation_id="q1",
                ),
                _make_execute_handler(rel_file="", content="", conversation_id="e2"),
            ],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 3, REASON_INVALID_STAGE_OUTPUT))

        # 4. Execute unexpectedly creates git commit (HEAD changed)
        def illegal_commit(argv, cwd):
            (cwd / "cheat.py").write_text("x = 1\n", encoding="utf-8")
            run_git(cwd, "add", "cheat.py")
            run_git(cwd, "commit", "-m", "sneaky agent commit")

        code, rec, calls = self._run_case(
            "07",
            "head-changed",
            [_make_execute_handler(rel_file="more.py", content="y=2\n", conversation_id="e-hd", extra_action=illegal_commit)],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 1, REASON_INVALID_STAGE_OUTPUT))

        # 5. Execute edits inside read-only local_tickets_dir (.scratch/)
        code, rec, calls = self._run_case(
            "08",
            "scratch-edit",
            [_make_execute_handler(rel_file=".scratch/esc/hacked.md", content="mutated\n", conversation_id="e-sc")],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 1, REASON_INVALID_STAGE_OUTPUT))

    def test_invalid_quality_outputs_escalate_immediately(self) -> None:
        from aegis_harness.models import CommandResult, REASON_INVALID_STAGE_OUTPUT

        # 1. Duplicate conversation_id (reuses Execute session)
        code, rec, calls = self._run_case(
            "09",
            "dup-conv",
            [
                _make_execute_handler(rel_file="f.py", content="x=1\n", conversation_id="same-conv"),
                _make_quality_handler(
                    review_path="docs/reviews/2026-12-14_esc--09-dup-conv_attempt-1_review.md",
                    conversation_id="same-conv",
                ),
            ],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 2, REASON_INVALID_STAGE_OUTPUT))

        # 2. Quality creates a commit (HEAD changed)
        def qual_commit(argv, cwd):
            p = cwd / "docs/reviews/2026-12-14_esc--10-qhead_attempt-1_review.md"
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("# Review\n", encoding="utf-8")
            run_git(cwd, "add", str(p))
            run_git(cwd, "commit", "-m", "agent commit")

        code, rec, calls = self._run_case(
            "10",
            "qhead",
            [
                _make_execute_handler(rel_file="f.py", content="x=1\n", conversation_id="e10"),
                _make_quality_handler(
                    review_path="docs/reviews/2026-12-14_esc--10-qhead_attempt-1_review.md",
                    conversation_id="q10",
                    write_review=False,
                    extra_action=qual_commit,
                ),
            ],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 2, REASON_INVALID_STAGE_OUTPUT))

        # 3. Quality edits production file in addition to review_path
        def edit_prod(argv, cwd):
            (cwd / "f.py").write_text("x=999\n", encoding="utf-8")

        code, rec, calls = self._run_case(
            "11",
            "q-edits-code",
            [
                _make_execute_handler(rel_file="f.py", content="x=1\n", conversation_id="e11"),
                _make_quality_handler(
                    review_path="docs/reviews/2026-12-14_esc--11-q-edits-code_attempt-1_review.md",
                    conversation_id="q11",
                    extra_action=edit_prod,
                ),
            ],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 2, REASON_INVALID_STAGE_OUTPUT))

        # 4. Quality writes extra stray file inside docs/reviews/
        def extra_review(argv, cwd):
            stray = cwd / "docs/reviews/stray.md"
            stray.parent.mkdir(parents=True, exist_ok=True)
            stray.write_text("stray\n", encoding="utf-8")

        code, rec, calls = self._run_case(
            "12",
            "q-stray",
            [
                _make_execute_handler(rel_file="f.py", content="x=1\n", conversation_id="e12"),
                _make_quality_handler(
                    review_path="docs/reviews/2026-12-14_esc--12-q-stray_attempt-1_review.md",
                    conversation_id="q12",
                    extra_action=extra_review,
                ),
            ],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 2, REASON_INVALID_STAGE_OUTPUT))

        # 5. Quality review_path is a symlink escaping outside worktree
        outside_rev = self.temp_repo._root_tmp / "outside-review.md"
        outside_rev.write_text("# Outside\n", encoding="utf-8")

        def make_symlink_review(argv, cwd):
            link = cwd / "docs/reviews/2026-12-14_esc--13-q-sym_attempt-1_review.md"
            link.parent.mkdir(parents=True, exist_ok=True)
            os.symlink(outside_rev, link)

        code, rec, calls = self._run_case(
            "13",
            "q-sym",
            [
                _make_execute_handler(rel_file="f.py", content="x=1\n", conversation_id="e13"),
                _make_quality_handler(
                    review_path="docs/reviews/2026-12-14_esc--13-q-sym_attempt-1_review.md",
                    conversation_id="q13",
                    write_review=False,
                    extra_action=make_symlink_review,
                ),
            ],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 2, REASON_INVALID_STAGE_OUTPUT))

        # 6. Contradictory APPROVE with blocking_count == 1
        code, rec, calls = self._run_case(
            "14",
            "q-contra-approve",
            [
                _make_execute_handler(rel_file="f.py", content="x=1\n", conversation_id="e14"),
                _make_quality_handler(
                    review_path="docs/reviews/2026-12-14_esc--14-q-contra-approve_attempt-1_review.md",
                    verdict="APPROVE",
                    blocking_count=1,
                    conversation_id="q14",
                ),
            ],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 2, REASON_INVALID_STAGE_OUTPUT))

        # 7. Contradictory REQUEST_CHANGES with blocking_count == 0
        code, rec, calls = self._run_case(
            "15",
            "q-contra-req",
            [
                _make_execute_handler(rel_file="f.py", content="x=1\n", conversation_id="e15"),
                _make_quality_handler(
                    review_path="docs/reviews/2026-12-14_esc--15-q-contra-req_attempt-1_review.md",
                    verdict="REQUEST_CHANGES",
                    blocking_count=0,
                    conversation_id="q15",
                ),
            ],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 2, REASON_INVALID_STAGE_OUTPUT))

        # 8. Stale Attempt-1 review_path reused on Attempt 2 (no file written in Quality 2)
        rev_a1 = "docs/reviews/2026-12-14_esc--16-q-stale_attempt-1_review.md"
        code, rec, calls = self._run_case(
            "16",
            "q-stale",
            [
                _make_execute_handler(rel_file="f.py", content="x=1\n", conversation_id="e16a"),
                _make_quality_handler(review_path=rev_a1, verdict="REQUEST_CHANGES", blocking_count=1, conversation_id="q16a"),
                _make_execute_handler(rel_file="f.py", content="x=2\n", conversation_id="e16b"),
                _make_quality_handler(review_path=rev_a1, verdict="APPROVE", blocking_count=0, conversation_id="q16b", write_review=False),
            ],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 4, REASON_INVALID_STAGE_OUTPUT))

        # 9. bool masquerading as integer in Quality blocking_count
        code, rec, calls = self._run_case(
            "17",
            "q-bool-int",
            [
                _make_execute_handler(rel_file="f.py", content="x=1\n", conversation_id="e17"),
                lambda argv, cwd, timeout: CommandResult(
                    returncode=0,
                    stdout=make_agy_success_stdout(
                        {
                            "verdict": "APPROVE",
                            "review_path": "docs/reviews/2026-12-14_esc--17-q-bool-int_attempt-1_review.md",
                            "blocking_count": False,
                            "summary": "bool int trap",
                        },
                        conversation_id="q17",
                    ),
                    stderr="",
                ),
            ],
        )
        self.assertEqual((code, len(calls), rec["escalation_reason"]), (2, 2, REASON_INVALID_STAGE_OUTPUT))

    def test_host_command_failed_on_git_commit_hook_failure(self) -> None:
        from aegis_harness.models import REASON_HOST_COMMAND_FAILED

        hook = self.temp_repo.repo_root / ".git" / "hooks" / "pre-commit"
        hook.write_text("#!/bin/sh\necho 'hook rejected commit' >&2\nexit 1\n", encoding="utf-8")
        os.chmod(hook, 0o755)
        try:
            code, rec, calls = self._run_case(
                "18",
                "hook-fail",
                [_make_execute_handler(rel_file="f.py", content="x=1\n", conversation_id="e18")],
            )
            self.assertEqual(code, 2)
            self.assertEqual(len(calls), 1)
            self.assertEqual(rec["escalation_reason"], REASON_HOST_COMMAND_FAILED)
            self.assertTrue(rec["host_errors"])
            self.assertEqual(rec["reflect"]["status"], "skipped")
        finally:
            hook.unlink(missing_ok=True)

    def test_worktree_conflict_on_existing_branch_or_worktree_preserves_and_escalates(self) -> None:
        from aegis_harness.models import REASON_WORKTREE_CONFLICT

        # Existing branch conflict
        run_git(self.temp_repo.repo_root, "branch", "aegis/esc--19-branch-conflict")
        code, rec, calls = self._run_case("19", "branch-conflict", [])
        self.assertEqual(code, 2)
        self.assertEqual(len(calls), 0)
        self.assertEqual(rec["escalation_reason"], REASON_WORKTREE_CONFLICT)
        self.assertIn("aegis/esc--19-branch-conflict", self.temp_repo.list_branches())

        # Existing worktree directory conflict (manual edits must stay untouched)
        existing_wt = self.temp_repo.repo_root / ".aegis" / "worktrees" / "esc--20-wt-conflict"
        existing_wt.mkdir(parents=True, exist_ok=True)
        sentinel = existing_wt / "manual.txt"
        sentinel.write_text("do not destroy\n", encoding="utf-8")
        code2, rec2, calls2 = self._run_case("20", "wt-conflict", [])
        self.assertEqual(code2, 2)
        self.assertEqual(len(calls2), 0)
        self.assertEqual(rec2["escalation_reason"], REASON_WORKTREE_CONFLICT)
        self.assertEqual(sentinel.read_text(encoding="utf-8"), "do not destroy\n")

    def test_missing_agy_binary_escalates_cleanly_and_releases_lock(self) -> None:
        from unittest import mock
        from aegis_harness.cli import run_cli
        from aegis_harness.models import REASON_INVALID_STAGE_OUTPUT
        from aegis_harness.runner import SubprocessCommandRunner

        self.temp_repo.add_local_ticket("esc", "21-missing-agy.md", title="Missing agy binary")
        real_popen = subprocess.Popen

        def _popen_missing_agy(cmd, *args, **kwargs):
            if isinstance(cmd, (list, tuple)) and cmd and cmd[0] == "agy":
                raise FileNotFoundError(2, "No such file or directory", "agy")
            return real_popen(cmd, *args, **kwargs)

        with mock.patch("aegis_harness.runner.subprocess.Popen", side_effect=_popen_missing_agy):
            code = run_cli(
                ["run", "--ticket", "esc/21-missing-agy"],
                repo_root=self.temp_repo.repo_root,
                command_runner=SubprocessCommandRunner(),
                stdout=io.StringIO(),
                stderr=io.StringIO(),
            )
        self.assertEqual(code, 2)
        slug = "esc--21-missing-agy"
        rec = self.temp_repo.read_run_record(slug)
        self.assertEqual(rec["final_status"], "escalated")
        self.assertEqual(rec["escalation_reason"], REASON_INVALID_STAGE_OUTPUT)
        state = self.temp_repo.read_state()
        self.assertEqual(state["tickets"]["esc/21-missing-agy"]["status"], "escalated")
        self.assertFalse((self.temp_repo.repo_root / ".aegis" / "locks" / f"{slug}.lock").exists())
        self.assertTrue((self.temp_repo.repo_root / ".aegis" / "worktrees" / slug).is_dir())

    def test_escalated_clean_empty_worktree_auto_cleans_on_explicit_rerun(self) -> None:
        from aegis_harness.cli import run_cli
        from aegis_harness.models import CommandResult
        from aegis_harness.workspace import WorkspaceManager

        self.temp_repo.add_local_ticket("esc", "22-clean-retry.md", title="Clean Retry")
        ws = WorkspaceManager(self.temp_repo.repo_root)
        # Simulate prior escalation that left a clean, zero-commit worktree/branch
        ws.create_worktree("esc--22-clean-retry", "aegis/esc--22-clean-retry", "main")
        ws.upsert_ticket_state(
            "esc/22-clean-retry",
            slug="esc--22-clean-retry",
            status="escalated",
            branch="aegis/esc--22-clean-retry",
            escalation_reason="stage_timeout",
            worktree_path=".aegis/worktrees/esc--22-clean-retry",
        )

        # Unattended wave `run` without `--ticket` MUST skip escalated local tickets (no loop!)
        runner_noop = ScriptedCommandRunner(handlers=[])
        rc_wave = run_cli(
            ["run"],
            repo_root=self.temp_repo.repo_root,
            command_runner=runner_noop,
            stdout=io.StringIO(),
        )
        self.assertEqual(rc_wave, 0)
        self.assertEqual(len(runner_noop.calls), 0)

        # Explicit `--ticket` auto-cleans the empty escalated worktree without prompting and succeeds
        def _exec(argv, cwd, timeout):
            (cwd / "retry_ok.py").write_text("OK = True\n", encoding="utf-8")
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "status": "completed",
                        "commit_message": "feat: clean retry",
                        "tests_command": "python3 -m unittest",
                        "tests_passed": True,
                        "summary": "Done.",
                    },
                    conversation_id="exec-22",
                ),
                stderr="",
            )

        def _qual(argv, cwd, timeout):
            review_rel = "docs/reviews/2026-12-15_esc--22-clean-retry_attempt-1_review.md"
            rf = cwd / review_rel
            rf.parent.mkdir(parents=True, exist_ok=True)
            rf.write_text("# Approved\n", encoding="utf-8")
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "verdict": "APPROVE",
                        "review_path": review_rel,
                        "blocking_count": 0,
                        "summary": "Approved.",
                    },
                    conversation_id="qual-22",
                ),
                stderr="",
            )

        def _refl(argv, cwd, timeout):
            return CommandResult(
                returncode=0,
                stdout=make_agy_success_stdout(
                    {
                        "changes_proposed": False,
                        "commit_message": None,
                        "files_changed": [],
                        "summary": "no changes proposed",
                    },
                    conversation_id="refl-22",
                ),
                stderr="",
            )

        rc_retry = run_cli(
            ["run", "--ticket", "esc/22-clean-retry"],
            repo_root=self.temp_repo.repo_root,
            command_runner=ScriptedCommandRunner(handlers=[_exec, _qual, _refl]),
            stdin=io.StringIO(""),
            stdout=io.StringIO(),
        )
        self.assertEqual(rc_retry, 0)
        self.assertEqual(
            self.temp_repo.read_state()["tickets"]["esc/22-clean-retry"]["status"],
            "ready_for_human_merge",
        )


class TestSubprocessCommandRunner(unittest.TestCase):
    def test_timeout_and_terminate_all_active_process_groups(self) -> None:
        import threading
        import time
        from aegis_harness.runner import SubprocessCommandRunner

        runner = SubprocessCommandRunner()

        # Timeout test
        res = runner.run([sys.executable, "-c", "import time; time.sleep(10)"], timeout=0.2)
        self.assertTrue(res.timed_out)

        # terminate_all_active test (for Ticket #8 forced abort seam)
        holder = {}

        def _bg() -> None:
            holder["res"] = runner.run([sys.executable, "-c", "import time; time.sleep(30)"], timeout=30.0)

        t = threading.Thread(target=_bg, daemon=True)
        t.start()
        deadline = time.monotonic() + 3.0
        while not runner._active_procs and time.monotonic() < deadline:
            time.sleep(0.02)
        self.assertTrue(runner._active_procs)
        runner.terminate_all_active(grace_seconds=1.0)
        t.join(timeout=3.0)
        self.assertFalse(t.is_alive())
        self.assertNotEqual(holder["res"].returncode, 0)


if __name__ == "__main__":
    unittest.main()
