"""CommandRunner seam and SubprocessCommandRunner with POSIX process-group tracking."""

from __future__ import annotations

import os
from pathlib import Path
import signal
import subprocess
import threading
import time
from typing import Optional, Protocol, Sequence, runtime_checkable

from .models import CommandResult


@runtime_checkable
class CommandRunner(Protocol):
    """Single subprocess injection seam for external CLIs (`agy`, `gh`)."""

    def run(
        self,
        argv: Sequence[str],
        *,
        cwd: Optional[Path] = None,
        timeout: Optional[float] = None,
        env: Optional[dict[str, str]] = None,
    ) -> CommandResult: ...

    def terminate_all_active(self, grace_seconds: float = 5.0) -> None: ...


class SubprocessCommandRunner:
    """Executes argv-only commands in isolated POSIX process groups (`start_new_session=True`)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._active_procs: dict[int, subprocess.Popen[str]] = {}

    def run(
        self,
        argv: Sequence[str],
        *,
        cwd: Optional[Path] = None,
        timeout: Optional[float] = None,
        env: Optional[dict[str, str]] = None,
    ) -> CommandResult:
        cmd = [str(part) for part in argv]
        if not cmd:
            raise ValueError("argv must be a non-empty sequence of strings.")

        proc = subprocess.Popen(
            cmd,
            cwd=str(cwd) if cwd is not None else None,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=env,
            shell=False,
            start_new_session=True,
        )
        pgid = proc.pid
        with self._lock:
            self._active_procs[pgid] = proc

        timed_out = False
        stdout = ""
        stderr = ""
        try:
            stdout, stderr = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            timed_out = True
            self._terminate_process_group(proc, pgid, grace_seconds=2.0)
            try:
                stdout, stderr = proc.communicate(timeout=2.0)
            except subprocess.TimeoutExpired:
                stdout, stderr = "", ""
        finally:
            with self._lock:
                self._active_procs.pop(pgid, None)

        returncode = proc.returncode if proc.returncode is not None else -1
        return CommandResult(
            returncode=returncode,
            stdout=stdout or "",
            stderr=stderr or "",
            timed_out=timed_out,
        )

    def _terminate_process_group(
        self,
        proc: subprocess.Popen[str],
        pgid: int,
        grace_seconds: float,
    ) -> None:
        try:
            os.killpg(pgid, signal.SIGTERM)
        except (ProcessLookupError, PermissionError, OSError):
            return
        deadline = time.monotonic() + max(0.0, grace_seconds)
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                return
            time.sleep(0.05)
        if proc.poll() is None:
            try:
                os.killpg(pgid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError, OSError):
                pass

    def terminate_all_active(self, grace_seconds: float = 5.0) -> None:
        """Send SIGTERM to all active child process groups, escalating to SIGKILL after grace."""
        with self._lock:
            snapshot = list(self._active_procs.items())

        if not snapshot:
            return

        for pgid, proc in snapshot:
            if proc.poll() is None:
                try:
                    os.killpg(pgid, signal.SIGTERM)
                except (ProcessLookupError, PermissionError, OSError):
                    pass

        deadline = time.monotonic() + max(0.0, grace_seconds)
        while time.monotonic() < deadline:
            if all(proc.poll() is not None for _, proc in snapshot):
                return
            time.sleep(0.05)

        for pgid, proc in snapshot:
            if proc.poll() is None:
                try:
                    os.killpg(pgid, signal.SIGKILL)
                except (ProcessLookupError, PermissionError, OSError):
                    pass
