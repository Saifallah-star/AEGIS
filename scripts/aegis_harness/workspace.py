"""Workspace, Lock, State, and real local Git manager for the AEGIS Harness."""

from __future__ import annotations

from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
from typing import Any, Callable, Iterator, Optional, TypeVar

from .models import (
    CommandResult,
    LockInfo,
    RunRecord,
    WatcherPidInfo,
    WorktreeInspection,
    utc_now_iso,
    utc_timestamp_compact,
)

T = TypeVar("T")


class HostCommandError(Exception):
    """Raised when a host-owned git or provider command fails."""

    def __init__(
        self,
        message: str,
        *,
        command: Optional[list[str]] = None,
        returncode: Optional[int] = None,
        stderr: str = "",
    ) -> None:
        super().__init__(message)
        self.command = command or []
        self.returncode = returncode
        self.stderr = stderr


class LockAlreadyHeldError(Exception):
    """Raised when atomic `O_CREAT | O_EXCL` per-Ticket lock acquisition collides."""


class WorktreeConflictError(Exception):
    """Raised when a Ticket's branch or worktree already exists on disk/in git."""


class WorkspaceManager:
    """Manages `.aegis/` state, locks, Run Records, worktrees, and host git operations."""

    def __init__(self, repo_root: Path) -> None:
        self.repo_root = repo_root.resolve()
        self.aegis_dir = self.repo_root / ".aegis"
        self.locks_dir = self.aegis_dir / "locks"
        self.runs_dir = self.aegis_dir / "runs"
        self.worktrees_dir = self.aegis_dir / "worktrees"
        self.state_path = self.aegis_dir / "state.json"
        self.state_lock_path = self.aegis_dir / "state.lock"
        self.git_lock_path = self.aegis_dir / "git.lock"
        self.watcher_pid_path = self.aegis_dir / "watcher.pid"
        self.watcher_log_path = self.aegis_dir / "watcher.log"
        self._state_thread_lock = threading.RLock()
        self._git_thread_lock = threading.RLock()
        self._lockfile_thread_lock = threading.RLock()
        self._state_lock_depth = 0
        self._git_lock_depth = 0

    def ensure_aegis_dirs(self) -> None:
        for directory in (self.aegis_dir, self.locks_dir, self.runs_dir, self.worktrees_dir):
            directory.mkdir(parents=True, exist_ok=True)

    # ------------------------------------------------------------------
    # Inter-process fcntl.flock locks & atomic JSON persistence
    # ------------------------------------------------------------------

    @contextmanager
    def state_lock(self) -> Iterator[None]:
        self.ensure_aegis_dirs()
        with self._state_thread_lock:
            if self._state_lock_depth > 0:
                self._state_lock_depth += 1
                try:
                    yield
                finally:
                    self._state_lock_depth -= 1
                return
            fh = open(self.state_lock_path, "a+", encoding="utf-8")
            try:
                fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
                self._state_lock_depth += 1
                try:
                    yield
                finally:
                    self._state_lock_depth -= 1
                    fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
            finally:
                fh.close()

    @contextmanager
    def git_lock(self) -> Iterator[None]:
        self.ensure_aegis_dirs()
        with self._git_thread_lock:
            if self._git_lock_depth > 0:
                self._git_lock_depth += 1
                try:
                    yield
                finally:
                    self._git_lock_depth -= 1
                return
            fh = open(self.git_lock_path, "a+", encoding="utf-8")
            try:
                fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
                self._git_lock_depth += 1
                try:
                    yield
                finally:
                    self._git_lock_depth -= 1
                    fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
            finally:
                fh.close()

    @staticmethod
    def atomic_write_json(path: Path, data: Any) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(
            prefix=f".{path.name}.",
            suffix=".tmp",
            dir=str(path.parent),
        )
        tmp_path = Path(tmp_name)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(data, fh, indent=2)
                fh.write("\n")
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp_path, path)
        except Exception:
            try:
                tmp_path.unlink(missing_ok=True)
            except OSError:
                pass
            raise

    @staticmethod
    def _default_state() -> dict[str, Any]:
        return {"schema_version": 1, "tickets": {}}

    def _read_state_unlocked(self) -> dict[str, Any]:
        if not self.state_path.is_file():
            return self._default_state()
        try:
            data = json.loads(self.state_path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("tickets"), dict):
                data.setdefault("schema_version", 1)
                return data
        except (OSError, json.JSONDecodeError):
            pass
        return self._default_state()

    def read_state(self) -> dict[str, Any]:
        with self.state_lock():
            return self._read_state_unlocked()

    def read_state_readonly(self) -> dict[str, Any]:
        """Read `.aegis/state.json` without creating `.aegis/` directories if absent."""
        if not self.state_path.is_file():
            return self._default_state()
        if self.aegis_dir.is_dir():
            with self.state_lock():
                return self._read_state_unlocked()
        return self._read_state_unlocked()

    def update_state(self, mutator: Callable[[dict[str, Any]], T]) -> T:
        with self.state_lock():
            state = self._read_state_unlocked()
            result = mutator(state)
            self.atomic_write_json(self.state_path, state)
            return result

    def upsert_ticket_state(self, ticket_id: str, **fields: Any) -> dict[str, Any]:
        def _mutate(state: dict[str, Any]) -> dict[str, Any]:
            tickets = state.setdefault("tickets", {})
            existing = dict(tickets.get(ticket_id) or {})
            entry = {
                "slug": existing.get("slug", ""),
                "status": existing.get("status", "in_progress"),
                "branch": existing.get("branch"),
                "head_sha": existing.get("head_sha"),
                "pr_ref": existing.get("pr_ref"),
                "worktree_path": existing.get("worktree_path"),
                "escalation_reason": existing.get("escalation_reason"),
                "reflect_branch": existing.get("reflect_branch"),
                "updated_at": utc_now_iso(),
                "completed_at": existing.get("completed_at"),
            }
            entry.update(fields)
            entry["updated_at"] = utc_now_iso()
            tickets[ticket_id] = entry
            return entry

        return self.update_state(_mutate)

    # ------------------------------------------------------------------
    # PID liveness, per-Ticket lockfiles, and watcher.pid helpers
    # ------------------------------------------------------------------

    @staticmethod
    def is_pid_alive(pid: int) -> bool:
        if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
            return False
        try:
            os.kill(pid, 0)
        except PermissionError:
            return True
        except ProcessLookupError:
            return False
        except OSError:
            return False

        # On Linux containers without an init reaper, exited detached processes may remain
        # in zombie ('Z') or dead ('X') state where os.kill(pid, 0) still returns None.
        try:
            stat_text = Path(f"/proc/{pid}/stat").read_text(encoding="utf-8", errors="ignore")
            rparen = stat_text.rfind(")")
            if rparen != -1:
                rest = stat_text[rparen + 1 :].lstrip()
                if rest and rest[0] in ("Z", "X"):
                    return False
        except OSError:
            pass
        return True

    def lock_path(self, slug: str) -> Path:
        return self.locks_dir / f"{slug}.lock"

    def acquire_ticket_lock(self, lock_info: LockInfo) -> Path:
        self.ensure_aegis_dirs()
        path = self.lock_path(lock_info.slug)
        try:
            fd = os.open(str(path), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644)
        except FileExistsError as exc:
            raise LockAlreadyHeldError(f"Ticket lock already exists: {path}") from exc
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(lock_info.to_dict(), fh, indent=2)
                fh.write("\n")
                fh.flush()
                os.fsync(fh.fileno())
        except Exception:
            path.unlink(missing_ok=True)
            raise
        return path

    def read_ticket_lock(self, slug: str) -> Optional[LockInfo]:
        return self.read_lock_file(self.lock_path(slug))

    @staticmethod
    def read_lock_file(path: Path) -> Optional[LockInfo]:
        if not path.is_file():
            return None
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return LockInfo.from_dict(data)
        except (OSError, json.JSONDecodeError, KeyError, TypeError, ValueError):
            return None
        return None

    def list_ticket_locks(self) -> list[tuple[Path, Optional[LockInfo]]]:
        if not self.locks_dir.is_dir():
            return []
        results: list[tuple[Path, Optional[LockInfo]]] = []
        for path in sorted(self.locks_dir.glob("*.lock")):
            results.append((path, self.read_lock_file(path)))
        return results

    def update_ticket_lock(self, slug: str, **updates: Any) -> Optional[LockInfo]:
        with self._lockfile_thread_lock:
            path = self.lock_path(slug)
            current = self.read_lock_file(path)
            if current is None:
                return None
            payload = current.to_dict()
            payload.update(updates)
            updated = LockInfo.from_dict(payload)
            self.atomic_write_json(path, updated.to_dict())
            return updated

    def release_ticket_lock(self, slug: str) -> None:
        with self._lockfile_thread_lock:
            self.lock_path(slug).unlink(missing_ok=True)

    def has_live_lock(self, slug: str) -> bool:
        path = self.lock_path(slug)
        if not path.exists():
            return False
        info = self.read_lock_file(path)
        if info is None:
            return True
        return self.is_pid_alive(info.pid)

    def read_watcher_pid_raw(self) -> Optional[dict[str, Any]]:
        if not self.watcher_pid_path.is_file():
            return None
        try:
            data = json.loads(self.watcher_pid_path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else None
        except (OSError, json.JSONDecodeError):
            return None

    def read_watcher_pid(self) -> Optional[WatcherPidInfo]:
        data = self.read_watcher_pid_raw()
        if data is None:
            return None
        try:
            return WatcherPidInfo.from_dict(data)
        except (KeyError, TypeError, ValueError):
            return None

    def write_watcher_pid(self, info: WatcherPidInfo, *, status: Optional[str] = None) -> None:
        self.ensure_aegis_dirs()
        payload = info.to_dict()
        payload["status"] = status or (
            "draining" if (info.drain_requested or info.force_abort_requested) else "running"
        )
        self.atomic_write_json(self.watcher_pid_path, payload)

    def remove_watcher_pid(self) -> None:
        self.watcher_pid_path.unlink(missing_ok=True)

    # ------------------------------------------------------------------
    # Run Record persistence & archiving
    # ------------------------------------------------------------------

    def run_record_path(self, slug: str) -> Path:
        return self.runs_dir / f"{slug}.json"

    def archive_run_record(self, slug: str) -> Optional[Path]:
        self.ensure_aegis_dirs()
        current = self.run_record_path(slug)
        if not current.is_file():
            return None
        ts = utc_timestamp_compact()
        candidate = self.runs_dir / f"{slug}.{ts}.json"
        counter = 1
        while candidate.exists():
            candidate = self.runs_dir / f"{slug}.{ts}-{counter}.json"
            counter += 1
        os.replace(current, candidate)
        return candidate

    def write_run_record(self, record: RunRecord) -> Path:
        self.ensure_aegis_dirs()
        path = self.run_record_path(record.slug)
        self.atomic_write_json(path, record.to_dict())
        return path

    def read_run_record(self, slug: str) -> Optional[dict[str, Any]]:
        path = self.run_record_path(slug)
        if not path.is_file():
            return None
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else None
        except (OSError, json.JSONDecodeError):
            return None

    # ------------------------------------------------------------------
    # Real local Git operations (argv-only, never shell=True)
    # ------------------------------------------------------------------

    def run_git(
        self,
        args: list[str],
        *,
        cwd: Optional[Path] = None,
        check: bool = True,
    ) -> CommandResult:
        cmd = ["git", *args]
        try:
            proc = subprocess.run(
                cmd,
                cwd=str(cwd or self.repo_root),
                capture_output=True,
                text=True,
                check=False,
            )
        except OSError as exc:
            if check:
                raise HostCommandError(
                    f"Failed to execute git command ({' '.join(cmd)}): {exc}",
                    command=cmd,
                    returncode=127,
                    stderr=str(exc),
                ) from exc
            return CommandResult(
                returncode=127,
                stdout="",
                stderr=str(exc),
            )
        result = CommandResult(
            returncode=proc.returncode,
            stdout=proc.stdout,
            stderr=proc.stderr,
        )
        if check and result.returncode != 0:
            raise HostCommandError(
                f"Git command failed ({result.returncode}): {' '.join(cmd)}: {result.stderr.strip()}",
                command=cmd,
                returncode=result.returncode,
                stderr=result.stderr,
            )
        return result

    def has_remote(self, remote: str = "origin") -> bool:
        res = self.run_git(["remote", "get-url", remote], check=False)
        return res.returncode == 0

    def fetch_base_branch(self, base_branch: str, remote: str = "origin") -> None:
        with self.git_lock():
            self.run_git(["fetch", remote, base_branch], check=True)

    def resolve_base_ref(self, base_branch: str, *, fetch: bool = True) -> str:
        if self.has_remote("origin"):
            if fetch:
                self.fetch_base_branch(base_branch, "origin")
            ref = f"origin/{base_branch}"
            self.run_git(["rev-parse", "--verify", ref], check=True)
            return ref
        self.run_git(["rev-parse", "--verify", base_branch], check=True)
        return base_branch

    def branch_exists(self, branch: str) -> bool:
        res = self.run_git(["show-ref", "--verify", "--quiet", f"refs/heads/{branch}"], check=False)
        return res.returncode == 0

    def worktree_path(self, slug: str) -> Path:
        return self.worktrees_dir / slug

    def worktree_exists(self, slug: str) -> bool:
        wt_path = self.worktree_path(slug)
        if wt_path.exists():
            return True
        res = self.run_git(["worktree", "list", "--porcelain"], check=False)
        if res.returncode == 0:
            wt_real = os.path.realpath(wt_path)
            for line in res.stdout.splitlines():
                if line.startswith("worktree "):
                    listed = line[len("worktree ") :].strip()
                    if os.path.realpath(listed) == wt_real:
                        return True
        return False

    def check_worktree_conflict(self, slug: str, branch: str) -> Optional[str]:
        wt_exists = self.worktree_exists(slug)
        br_exists = self.branch_exists(branch)
        if wt_exists and br_exists:
            return f"Both worktree '.aegis/worktrees/{slug}' and branch '{branch}' already exist."
        if wt_exists:
            return f"Worktree '.aegis/worktrees/{slug}' already exists."
        if br_exists:
            return f"Branch '{branch}' already exists."
        return None

    def inspect_existing_worktree(
        self,
        slug: str,
        branch: str,
        base_ref: str,
    ) -> WorktreeInspection:
        """Fast read-only inspection of any existing Ticket worktree and branch."""
        wt_exists = self.worktree_exists(slug)
        br_exists = self.branch_exists(branch)
        wt_path = self.worktree_path(slug)
        uncommitted: list[tuple[str, str]] = []
        commits_ahead = 0

        if wt_exists and wt_path.is_dir():
            try:
                uncommitted = self.get_status_porcelain(wt_path)
            except HostCommandError:
                uncommitted = [("??", "<unreadable-worktree>")]

        if br_exists:
            rev_res = self.run_git(
                ["rev-list", "--count", f"{base_ref}..{branch}"],
                check=False,
            )
            if rev_res.returncode == 0:
                try:
                    commits_ahead = int(rev_res.stdout.strip())
                except ValueError:
                    commits_ahead = 0

        if not wt_exists and not br_exists:
            summary = "No existing worktree or branch."
        else:
            parts: list[str] = []
            if wt_exists and br_exists:
                parts.append(f"Worktree '.aegis/worktrees/{slug}' and branch '{branch}' already exist")
            elif wt_exists:
                parts.append(f"Worktree '.aegis/worktrees/{slug}' already exists")
            else:
                parts.append(f"Branch '{branch}' already exists")

            change_bits: list[str] = []
            if uncommitted:
                sample = ", ".join(p for _, p in uncommitted[:5])
                suffix = f" (+{len(uncommitted) - 5} more)" if len(uncommitted) > 5 else ""
                change_bits.append(f"{len(uncommitted)} uncommitted file(s): {sample}{suffix}")
            if commits_ahead > 0:
                change_bits.append(f"{commits_ahead} commit(s) ahead of {base_ref}")
            if change_bits:
                summary = f"{parts[0]} with {' and '.join(change_bits)}."
            else:
                summary = f"{parts[0]} with no uncommitted or committed changes."

        return WorktreeInspection(
            worktree_exists=wt_exists,
            branch_exists=br_exists,
            worktree_path=wt_path if wt_path.exists() else None,
            uncommitted_entries=uncommitted,
            commits_ahead=commits_ahead,
            summary=summary,
        )

    def clean_worktree_and_branch(self, slug: str, branch: str) -> None:
        """Remove an existing Ticket worktree and delete its local branch."""
        wt_path = self.worktree_path(slug)
        if wt_path.exists() or self.worktree_exists(slug):
            self.remove_worktree(wt_path, force=True)
        if self.branch_exists(branch):
            self.delete_branch(branch, force=True)

    def ensure_resume_worktree(self, slug: str, branch: str, base_ref: str) -> Path:
        """Reuse an existing Ticket worktree/branch for `resume`, or create fresh if absent."""
        self.ensure_aegis_dirs()
        wt_path = self.worktree_path(slug)
        with self.git_lock():
            if wt_path.is_dir():
                head_res = self.run_git(
                    ["rev-parse", "--abbrev-ref", "HEAD"],
                    cwd=wt_path,
                    check=False,
                )
                if head_res.returncode != 0:
                    raise WorktreeConflictError(
                        f"Existing resume directory '.aegis/worktrees/{slug}' is not a valid git worktree."
                    )
                cur_branch = head_res.stdout.strip()
                if cur_branch != branch:
                    raise WorktreeConflictError(
                        f"Existing worktree '.aegis/worktrees/{slug}' is on branch '{cur_branch}', expected '{branch}'."
                    )
                return wt_path

            if wt_path.exists():
                raise WorktreeConflictError(
                    f"Existing path '.aegis/worktrees/{slug}' is not a directory."
                )

            if self.branch_exists(branch):
                self.run_git(["worktree", "add", str(wt_path), branch], check=True)
                return wt_path

            self.run_git(["worktree", "add", "-b", branch, str(wt_path), base_ref], check=True)
            return wt_path

    def create_worktree(self, slug: str, branch: str, base_ref: str) -> Path:
        self.ensure_aegis_dirs()
        conflict = self.check_worktree_conflict(slug, branch)
        if conflict is not None:
            raise WorktreeConflictError(conflict)
        wt_path = self.worktree_path(slug)
        with self.git_lock():
            # Re-check under git_lock before creation
            conflict = self.check_worktree_conflict(slug, branch)
            if conflict is not None:
                raise WorktreeConflictError(conflict)
            self.run_git(["worktree", "add", "-b", branch, str(wt_path), base_ref], check=True)
        return wt_path

    def remove_worktree(self, wt_path: Path, *, force: bool = True) -> None:
        with self.git_lock():
            args = ["worktree", "remove"]
            if force:
                args.append("--force")
            args.append(str(wt_path))
            self.run_git(args, check=False)
            self.run_git(["worktree", "prune"], check=False)
        if wt_path.exists():
            shutil.rmtree(wt_path, ignore_errors=True)

    def delete_branch(self, branch: str, *, force: bool = True) -> None:
        flag = "-D" if force else "-d"
        with self.git_lock():
            self.run_git(["branch", flag, branch], check=False)

    def get_head_sha(self, cwd: Optional[Path] = None) -> str:
        res = self.run_git(["rev-parse", "HEAD"], cwd=cwd, check=True)
        return res.stdout.strip()

    def get_status_porcelain(self, cwd: Path) -> list[tuple[str, str]]:
        """Return list of `(xy_status, posix_path)` using `-uall -z` so nested untracked files are listed individually."""
        res = self.run_git(["status", "--porcelain=v1", "-uall", "-z"], cwd=cwd, check=True)
        entries: list[tuple[str, str]] = []
        tokens = res.stdout.split("\0")
        idx = 0
        while idx < len(tokens):
            token = tokens[idx]
            idx += 1
            if not token:
                continue
            status = token[:2]
            path = token[3:]
            entries.append((status, path))
            if (status[0] in ("R", "C") or status[1] in ("R", "C")) and idx < len(tokens):
                orig_path = tokens[idx]
                idx += 1
                entries.append((status, orig_path))
        return entries

    def stage_and_commit(
        self,
        cwd: Path,
        message: str,
        *,
        paths: Optional[list[str]] = None,
    ) -> str:
        if paths is None:
            self.run_git(["add", "-A"], cwd=cwd, check=True)
        else:
            self.run_git(["add", "--", *paths], cwd=cwd, check=True)
        self.run_git(["commit", "-m", message], cwd=cwd, check=True)
        return self.get_head_sha(cwd)

    def push_branch(self, cwd: Path, branch: str, remote: str = "origin") -> None:
        with self.git_lock():
            self.run_git(["push", "-u", remote, branch], cwd=cwd, check=True)

    def get_diff_name_only(self, cwd: Path, rev_range: str) -> list[str]:
        res = self.run_git(["diff", "--name-only", rev_range], cwd=cwd, check=True)
        return [line.strip() for line in res.stdout.splitlines() if line.strip()]

    def is_ancestor(self, ancestor_sha: str, descendant_ref: str) -> bool:
        res = self.run_git(
            ["merge-base", "--is-ancestor", ancestor_sha, descendant_ref],
            check=False,
        )
        return res.returncode == 0

    def file_exists_at_ref(self, ref: str, rel_path: str) -> bool:
        res = self.run_git(["cat-file", "-t", f"{ref}:{rel_path}"], check=False)
        return res.returncode == 0 and res.stdout.strip() == "blob"

    # ------------------------------------------------------------------
    # Untracked Spec & Reflect input staging helpers
    # ------------------------------------------------------------------

    @staticmethod
    def stage_untracked_spec(worktree: Path, spec_abs_path: Path) -> Path:
        dest = worktree / ".aegis" / "ticket-context" / "spec.md"
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(spec_abs_path, dest)
        return dest

    @staticmethod
    def stage_spec_content(worktree: Path, content: str) -> Path:
        dest = worktree / ".aegis" / "ticket-context" / "spec.md"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(content, encoding="utf-8")
        return dest

    @staticmethod
    def cleanup_ticket_context(worktree: Path) -> None:
        ctx_dir = worktree / ".aegis" / "ticket-context"
        if ctx_dir.exists():
            shutil.rmtree(ctx_dir, ignore_errors=True)

    @staticmethod
    def stage_reflect_inputs(
        reflect_worktree: Path,
        run_record_path: Path,
        review_files: list[Path],
    ) -> Path:
        dest_dir = reflect_worktree / ".aegis" / "reflect-input"
        reviews_dest = dest_dir / "reviews"
        reviews_dest.mkdir(parents=True, exist_ok=True)
        if run_record_path.is_file():
            shutil.copy2(run_record_path, dest_dir / "run_record.json")
        for review_file in review_files:
            if review_file.is_file():
                shutil.copy2(review_file, reviews_dest / review_file.name)
        return dest_dir

    @staticmethod
    def cleanup_reflect_inputs(reflect_worktree: Path) -> None:
        reflect_dir = reflect_worktree / ".aegis" / "reflect-input"
        if reflect_dir.exists():
            shutil.rmtree(reflect_dir, ignore_errors=True)
