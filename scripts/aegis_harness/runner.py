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
        self._first_sigterm_at: dict[int, float] = {}
        self._sigkill_not_before: dict[int, float] = {}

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

        try:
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
        except OSError as exc:
            return CommandResult(
                returncode=127,
                stdout="",
                stderr=str(exc),
                timed_out=False,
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
                try:
                    proc.kill()
                except OSError:
                    pass
                for stream in (proc.stdout, proc.stderr):
                    if stream is not None:
                        try:
                            stream.close()
                        except OSError:
                            pass
                try:
                    proc.wait(timeout=0.5)
                except subprocess.TimeoutExpired:
                    pass
                stdout, stderr = "", ""
        finally:
            with self._lock:
                self._active_procs.pop(pgid, None)
                self._first_sigterm_at.pop(pgid, None)
                self._sigkill_not_before.pop(pgid, None)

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
        """Send SIGTERM to all active child process groups, escalating to SIGKILL after per-pgid grace.

        Tracks `first_sigterm_at` per `pgid` so concurrent or repeated calls remain idempotent
        and never send `SIGKILL` before a process group's full grace period has elapsed.
        """
        grace = max(0.0, float(grace_seconds))
        now = time.monotonic()
        with self._lock:
            snapshot = list(self._active_procs.items())
            to_sigterm: list[int] = []
            deadlines: dict[int, float] = {}
            for pgid, proc in snapshot:
                if proc.poll() is not None:
                    self._first_sigterm_at.pop(pgid, None)
                    self._sigkill_not_before.pop(pgid, None)
                    continue
                if pgid not in self._first_sigterm_at:
                    self._first_sigterm_at[pgid] = now
                    to_sigterm.append(pgid)
                first_at = self._first_sigterm_at[pgid]
                candidate_deadline = first_at + grace
                existing_deadline = self._sigkill_not_before.get(pgid, 0.0)
                deadline = max(candidate_deadline, existing_deadline)
                self._sigkill_not_before[pgid] = deadline
                deadlines[pgid] = deadline

        if not deadlines:
            return

        for pgid in to_sigterm:
            try:
                os.killpg(pgid, signal.SIGTERM)
            except (ProcessLookupError, PermissionError, OSError):
                pass

        killed: set[int] = set()
        while True:
            now = time.monotonic()
            pending_deadlines: list[float] = []
            for pgid, proc in snapshot:
                deadline = deadlines.get(pgid)
                if deadline is None or pgid in killed:
                    continue
                if proc.poll() is not None:
                    with self._lock:
                        self._first_sigterm_at.pop(pgid, None)
                        self._sigkill_not_before.pop(pgid, None)
                    continue
                if now >= deadline:
                    killed.add(pgid)
                    try:
                        os.killpg(pgid, signal.SIGKILL)
                    except (ProcessLookupError, PermissionError, OSError):
                        pass
                else:
                    pending_deadlines.append(deadline)

            if not pending_deadlines:
                return
            sleep_for = min(0.05, max(0.0, min(pending_deadlines) - time.monotonic()))
            if sleep_for > 0:
                time.sleep(sleep_for)
