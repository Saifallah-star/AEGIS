"""Shared test helpers for AEGIS Automation Harness test suites (#6-#9).

Provides real temporary git repositories (offline and with local bare origin)
and a programmable stub CommandRunner for `agy` (and `gh` in #7) without
mocking internal harness modules or real git operations.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from typing import Any, Callable, Optional, Sequence
import uuid


def run_git(
    repo_dir: Path,
    *args: str,
    check: bool = True,
) -> subprocess.CompletedProcess[str]:
    """Run real git command in repo_dir."""
    return subprocess.run(
        ["git", *args],
        cwd=str(repo_dir),
        capture_output=True,
        text=True,
        check=check,
    )


def make_agy_success_stdout(
    structured_output: dict[str, Any],
    *,
    conversation_id: Optional[str] = None,
    duration_seconds: float = 1.5,
    num_turns: int = 2,
    usage: Optional[dict[str, int]] = None,
) -> str:
    """Build a prototype-verified `agy -p --output-format json` success envelope."""
    envelope = {
        "conversation_id": conversation_id or f"conv-{uuid.uuid4()}",
        "status": "SUCCESS",
        "response": json.dumps(structured_output),
        "duration_seconds": duration_seconds,
        "num_turns": num_turns,
        "structured_output": structured_output,
        "usage": usage
        or {
            "input_tokens": 1200,
            "output_tokens": 250,
            "thinking_tokens": 100,
            "cache_read_tokens": 0,
            "total_tokens": 1450,
        },
    }
    return json.dumps(envelope)


def make_agy_timeout_stdout(
    *,
    conversation_id: Optional[str] = None,
    error: str = "print timeout after 1s with the turn still in progress; the response is partial",
) -> str:
    """Build a prototype-verified `agy -p` timeout envelope (exit code 3)."""
    envelope = {
        "conversation_id": conversation_id or f"timeout-{uuid.uuid4()}",
        "status": "ERROR",
        "response": "",
        "error": error,
        "duration_seconds": 0,
        "num_turns": 0,
        "usage": {
            "input_tokens": 0,
            "output_tokens": 0,
            "thinking_tokens": 0,
            "cache_read_tokens": 0,
            "total_tokens": 0,
        },
        "finished_reason": "print_timeout",
    }
    return json.dumps(envelope)


def extract_prompt_from_argv(argv: Sequence[str]) -> str:
    """Extract prompt text passed via `--prompt=<text>` or `-p <text>`."""
    for idx, arg in enumerate(argv):
        if arg.startswith("--prompt="):
            return arg[len("--prompt=") :]
        if arg in ("-p", "--print", "--prompt") and idx + 1 < len(argv):
            return argv[idx + 1]
    return ""


def extract_schema_stage_from_argv(argv: Sequence[str]) -> str:
    """Infer stage name from the `--json-schema <path>` argument."""
    for idx, arg in enumerate(argv):
        if arg == "--json-schema" and idx + 1 < len(argv):
            name = Path(argv[idx + 1]).name
            if "execute" in name:
                return "execute"
            if "quality" in name:
                return "quality"
            if "reflect" in name:
                return "reflect"
    return "unknown"


class TempHarnessRepo:
    """Real temporary git repository (offline or paired with local bare origin)."""

    def __init__(
        self,
        *,
        with_origin: bool = False,
        base_branch: str = "main",
        configure_git_identity: bool = True,
    ) -> None:
        self.base_branch = base_branch
        self.with_origin = with_origin
        self._root_tmp = Path(tempfile.mkdtemp(prefix="aegis-harness-test-"))
        self.repo_root = self._root_tmp / "repo"
        self.repo_root.mkdir(parents=True, exist_ok=True)
        self.origin_dir: Optional[Path] = None

        run_git(self.repo_root, "init", "-b", base_branch)
        if configure_git_identity:
            run_git(self.repo_root, "config", "user.name", "AEGIS Test User")
            run_git(self.repo_root, "config", "user.email", "test@aegis.local")

        (self.repo_root / ".gitignore").write_text(
            ".aegis/*\n!.aegis/harness.json\n",
            encoding="utf-8",
        )
        (self.repo_root / "README.md").write_text("# Test Repo\n", encoding="utf-8")
        run_git(self.repo_root, "add", ".gitignore", "README.md")
        if configure_git_identity:
            run_git(self.repo_root, "commit", "-m", "chore: initial commit")
        else:
            subprocess.run(
                [
                    "git",
                    "-c",
                    "user.name=Init",
                    "-c",
                    "user.email=init@example.com",
                    "commit",
                    "-m",
                    "chore: initial commit",
                ],
                cwd=str(self.repo_root),
                capture_output=True,
                text=True,
                check=True,
            )

        if with_origin:
            self.origin_dir = self._root_tmp / "origin.git"
            run_git(self._root_tmp, "init", "--bare", str(self.origin_dir))
            run_git(self.repo_root, "remote", "add", "origin", str(self.origin_dir))
            run_git(self.repo_root, "push", "-u", "origin", base_branch)

    def cleanup(self) -> None:
        shutil.rmtree(self._root_tmp, ignore_errors=True)

    def write_config(self, overrides: Optional[dict[str, Any]] = None) -> Path:
        config: dict[str, Any] = {
            "provider": "local_markdown",
            "base_branch": self.base_branch,
            "maintainers": [],
            "local_tickets_dir": ".scratch",
            "labels": {
                "ready": "ready-for-agent",
                "in_progress": "in-progress",
                "human": "ready-for-human",
            },
            "max_parallel_worktrees": 2,
            "retry_budget": 2,
            "poll_interval_seconds": 5,
            "heartbeat_interval_seconds": 5,
            "allow_network_in_execute": False,
            "timeouts": {
                "execute": "60s",
                "quality": "60s",
                "reflect": "60s",
            },
        }
        if overrides:
            for key, value in overrides.items():
                if isinstance(value, dict) and isinstance(config.get(key), dict):
                    config[key] = {**config[key], **value}
                else:
                    config[key] = value
        cfg_path = self.repo_root / ".aegis" / "harness.json"
        cfg_path.parent.mkdir(parents=True, exist_ok=True)
        cfg_path.write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
        return cfg_path

    def write_file(
        self,
        rel_path: str,
        content: str,
        *,
        commit: bool = False,
        message: Optional[str] = None,
    ) -> Path:
        target = self.repo_root / rel_path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        if commit:
            run_git(self.repo_root, "add", rel_path)
            run_git(self.repo_root, "commit", "-m", message or f"chore: add {rel_path}")
            if self.with_origin:
                run_git(self.repo_root, "push", "origin", self.base_branch)
        return target

    def add_local_ticket(
        self,
        feature_slug: str,
        filename: str,
        *,
        title: str = "Sample Ticket",
        labels: str = "ready-for-agent",
        spec: Optional[str] = None,
        blocked_by: Optional[str] = None,
        status: Optional[str] = None,
        body: str = "Implement the requested change with tests.",
        local_tickets_dir: str = ".scratch",
        commit: bool = False,
    ) -> Path:
        lines = [f"# {title}", ""]
        if labels is not None:
            lines.append(f"Labels: {labels}")
        if spec is not None:
            lines.append(f"Spec: {spec}")
        if blocked_by is not None:
            lines.append(f"Blocked by: {blocked_by}")
        if status is not None:
            lines.append(f"Status: {status}")
        lines.extend(["", "## Details", body, ""])
        rel_path = f"{local_tickets_dir}/{feature_slug}/issues/{filename}"
        return self.write_file(rel_path, "\n".join(lines), commit=commit)

    def merge_branch_to_base(self, branch: str) -> str:
        run_git(self.repo_root, "checkout", self.base_branch)
        run_git(self.repo_root, "merge", "--no-ff", branch, "-m", f"merge: {branch}")
        if self.with_origin:
            run_git(self.repo_root, "push", "origin", self.base_branch)
        return run_git(self.repo_root, "rev-parse", "HEAD").stdout.strip()

    def read_state(self) -> dict[str, Any]:
        return json.loads((self.repo_root / ".aegis" / "state.json").read_text(encoding="utf-8"))

    def read_run_record(self, slug: str) -> dict[str, Any]:
        return json.loads(
            (self.repo_root / ".aegis" / "runs" / f"{slug}.json").read_text(encoding="utf-8")
        )

    def list_branches(self) -> list[str]:
        out = run_git(self.repo_root, "branch", "--format=%(refname:short)").stdout
        return [line.strip() for line in out.splitlines() if line.strip()]

    def git_log_subjects(self, ref: str = "HEAD") -> list[str]:
        out = run_git(self.repo_root, "log", "--format=%s", ref).stdout
        return [line.strip() for line in out.splitlines() if line.strip()]


class ScriptedCommandRunner:
    """Injectable CommandRunner stub for external CLI commands (`agy`, `gh`).

    Handlers receive `(argv, cwd, timeout)` and return a `CommandResult`.
    """

    def __init__(
        self,
        handlers: Optional[Sequence[Callable[[Sequence[str], Optional[Path], Optional[float]], Any]]] = None,
        *,
        fallback: Optional[Callable[[Sequence[str], Optional[Path], Optional[float]], Any]] = None,
    ) -> None:
        self._handlers = list(handlers or [])
        self._fallback = fallback
        self.calls: list[dict[str, Any]] = []
        self.terminated = False

    def run(
        self,
        argv: Sequence[str],
        *,
        cwd: Optional[Path] = None,
        timeout: Optional[float] = None,
        env: Optional[dict[str, str]] = None,
    ) -> Any:
        call_record = {
            "argv": list(argv),
            "cwd": Path(cwd) if cwd is not None else None,
            "timeout": timeout,
            "env": dict(env) if env is not None else None,
            "stage": extract_schema_stage_from_argv(argv),
            "prompt": extract_prompt_from_argv(argv),
        }
        self.calls.append(call_record)
        if self._handlers:
            handler = self._handlers.pop(0)
            return handler(argv, call_record["cwd"], timeout)
        if self._fallback is not None:
            return self._fallback(argv, call_record["cwd"], timeout)
        raise AssertionError(f"Unexpected command invocation with no scripted handler: {argv}")

    def terminate_all_active(self, grace_seconds: float = 5.0) -> None:
        self.terminated = True
