"""Typed domain models, constants, exit codes, and UTC timestamp helpers."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

# CLI Exit Codes (Spec #5 Section 1)
EXIT_OK = 0
EXIT_ERROR = 1
EXIT_ESCALATED = 2

# The 8 Escalation Reason Constants (Spec #5 Section 6)
REASON_RETRY_BUDGET_EXHAUSTED = "retry_budget_exhausted"
REASON_EXECUTE_FAILED = "execute_failed"
REASON_STAGE_TIMEOUT = "stage_timeout"
REASON_INVALID_STAGE_OUTPUT = "invalid_stage_output"
REASON_HOST_COMMAND_FAILED = "host_command_failed"
REASON_WORKTREE_CONFLICT = "worktree_conflict"
REASON_STALE_LOCK_CRASH = "stale_lock_crash"
REASON_ABORTED_BY_USER = "aborted_by_user"

ESCALATION_REASONS = frozenset(
    {
        REASON_RETRY_BUDGET_EXHAUSTED,
        REASON_EXECUTE_FAILED,
        REASON_STAGE_TIMEOUT,
        REASON_INVALID_STAGE_OUTPUT,
        REASON_HOST_COMMAND_FAILED,
        REASON_WORKTREE_CONFLICT,
        REASON_STALE_LOCK_CRASH,
        REASON_ABORTED_BY_USER,
    }
)

REFLECT_ELIGIBLE_ESCALATION_REASONS = frozenset(
    {
        REASON_RETRY_BUDGET_EXHAUSTED,
        REASON_EXECUTE_FAILED,
        REASON_STAGE_TIMEOUT,
        REASON_INVALID_STAGE_OUTPUT,
    }
)


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format (`YYYY-MM-DDTHH:MM:SSZ`)."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def utc_timestamp_compact() -> str:
    """Return compact UTC timestamp (`YYYYMMDD-HHMMSS`) for branches and archives."""
    return datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")


def utc_date_str() -> str:
    """Return current UTC date (`YYYY-MM-DD`) for review filenames."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


@dataclass
class ReadyTicket:
    ticket_id: str
    slug: str
    title: str
    body: str
    spec_path: str
    branch: str
    provider: str
    source_path: Optional[str] = None
    spec_is_untracked: bool = False
    spec_content: Optional[str] = None
    reentry_mode: str = "fresh"  # "fresh" | "escalated" | "resume"
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class WorktreeInspection:
    worktree_exists: bool
    branch_exists: bool
    worktree_path: Optional[Path]
    uncommitted_entries: list[tuple[str, str]]
    commits_ahead: int
    summary: str

    @property
    def exists(self) -> bool:
        return self.worktree_exists or self.branch_exists

    @property
    def has_changes(self) -> bool:
        return bool(self.uncommitted_entries) or self.commits_ahead > 0


@dataclass
class CommandResult:
    returncode: int
    stdout: str
    stderr: str
    timed_out: bool = False


@dataclass
class StageOutcome:
    stage: str
    ok: bool
    classification: str  # "success" | "stage_timeout" | "invalid_stage_output"
    structured_output: Optional[dict[str, Any]] = None
    conversation_id: Optional[str] = None
    duration_seconds: float = 0.0
    num_turns: int = 0
    usage: dict[str, Any] = field(default_factory=dict)
    error: Optional[str] = None
    raw_exit_code: Optional[int] = None


@dataclass
class ExecuteRecord:
    status: Optional[str] = None
    commit_sha: Optional[str] = None
    commit_message: Optional[str] = None
    tests_command: Optional[str] = None
    tests_passed: Optional[bool] = None
    summary: Optional[str] = None
    conversation_id: Optional[str] = None
    duration_seconds: float = 0.0
    num_turns: int = 0
    usage: dict[str, Any] = field(default_factory=dict)
    error: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class QualityRecord:
    verdict: Optional[str] = None
    blocking_count: Optional[int] = None
    review_path: Optional[str] = None
    commit_sha: Optional[str] = None
    summary: Optional[str] = None
    conversation_id: Optional[str] = None
    duration_seconds: float = 0.0
    num_turns: int = 0
    usage: dict[str, Any] = field(default_factory=dict)
    error: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class AttemptRecord:
    attempt: int
    execute: Optional[ExecuteRecord] = None
    quality: Optional[QualityRecord] = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "attempt": self.attempt,
            "execute": self.execute.to_dict() if self.execute is not None else None,
            "quality": self.quality.to_dict() if self.quality is not None else None,
        }


@dataclass
class ReflectRecord:
    status: str = "pending"  # "pending" | "completed" | "skipped" | "warning"
    changes_proposed: bool = False
    commit_sha: Optional[str] = None
    files_changed: list[str] = field(default_factory=list)
    draft_pr_ref: Optional[str] = None
    reflect_branch: Optional[str] = None
    summary: Optional[str] = None
    conversation_id: Optional[str] = None
    duration_seconds: float = 0.0
    num_turns: int = 0
    usage: dict[str, Any] = field(default_factory=dict)
    error: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class RunRecord:
    ticket_id: str
    slug: str
    provider: str
    spec: str
    branch: str
    pr_ref: Optional[str] = None
    final_status: str = "in_progress"  # "in_progress" | "ready_for_human_merge" | "escalated"
    escalation_reason: Optional[str] = None
    preserved_worktree: Optional[str] = None
    started_at: str = field(default_factory=utc_now_iso)
    finished_at: Optional[str] = None
    host_errors: list[str] = field(default_factory=list)
    attempts: list[AttemptRecord] = field(default_factory=list)
    reflect: ReflectRecord = field(default_factory=ReflectRecord)

    def to_dict(self) -> dict[str, Any]:
        return {
            "ticket_id": self.ticket_id,
            "slug": self.slug,
            "provider": self.provider,
            "spec": self.spec,
            "branch": self.branch,
            "pr_ref": self.pr_ref,
            "final_status": self.final_status,
            "escalation_reason": self.escalation_reason,
            "preserved_worktree": self.preserved_worktree,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "host_errors": list(self.host_errors),
            "attempts": [a.to_dict() for a in self.attempts],
            "reflect": self.reflect.to_dict(),
        }


@dataclass
class TicketStateEntry:
    slug: str
    status: str  # "in_progress" | "ready_for_human_merge" | "completed" | "escalated"
    branch: Optional[str] = None
    head_sha: Optional[str] = None
    pr_ref: Optional[str] = None
    worktree_path: Optional[str] = None
    escalation_reason: Optional[str] = None
    reflect_branch: Optional[str] = None
    updated_at: str = field(default_factory=utc_now_iso)
    completed_at: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "TicketStateEntry":
        return cls(
            slug=str(data.get("slug", "")),
            status=str(data.get("status", "")),
            branch=data.get("branch"),
            head_sha=data.get("head_sha"),
            pr_ref=data.get("pr_ref"),
            worktree_path=data.get("worktree_path"),
            escalation_reason=data.get("escalation_reason"),
            reflect_branch=data.get("reflect_branch"),
            updated_at=str(data.get("updated_at", utc_now_iso())),
            completed_at=data.get("completed_at"),
        )


@dataclass
class LockInfo:
    pid: int
    ticket_id: str
    slug: str
    stage: str
    attempt: int
    started_at: str
    heartbeat_at: str
    worktree_path: Optional[str] = None
    branch: Optional[str] = None
    reflect_worktree_path: Optional[str] = None
    reflect_branch: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "LockInfo":
        return cls(
            pid=int(data["pid"]),
            ticket_id=str(data["ticket_id"]),
            slug=str(data["slug"]),
            stage=str(data["stage"]),
            attempt=int(data["attempt"]),
            started_at=str(data["started_at"]),
            heartbeat_at=str(data["heartbeat_at"]),
            worktree_path=data.get("worktree_path"),
            branch=data.get("branch"),
            reflect_worktree_path=data.get("reflect_worktree_path"),
            reflect_branch=data.get("reflect_branch"),
        )


@dataclass
class WatcherPidInfo:
    pid: int
    started_at: str
    drain_requested: bool = False
    force_abort_requested: bool = False
    log_path: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "WatcherPidInfo":
        return cls(
            pid=int(data["pid"]),
            started_at=str(data["started_at"]),
            drain_requested=bool(data.get("drain_requested", False)),
            force_abort_requested=bool(data.get("force_abort_requested", False)),
            log_path=data.get("log_path"),
        )
