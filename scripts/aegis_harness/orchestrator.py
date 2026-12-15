"""TicketLifecycleOrchestrator: bounded Execute -> Quality -> Reflect state machine."""

from __future__ import annotations

from contextlib import nullcontext
import logging
import os
from pathlib import Path, PurePosixPath
import threading
from typing import Any, Callable, ContextManager, Literal, Optional

from .config import HarnessConfig
from .models import (
    AttemptRecord,
    ExecuteRecord,
    LockInfo,
    QualityRecord,
    REASON_ABORTED_BY_USER,
    REASON_EXECUTE_FAILED,
    REASON_HOST_COMMAND_FAILED,
    REASON_INVALID_STAGE_OUTPUT,
    REASON_RETRY_BUDGET_EXHAUSTED,
    REASON_WORKTREE_CONFLICT,
    REFLECT_ELIGIBLE_ESCALATION_REASONS,
    ReadyTicket,
    ReflectRecord,
    RunRecord,
    WorktreeInspection,
    utc_date_str,
    utc_now_iso,
)
from .providers import BacklogProvider
from .reflect import cleanup_temporary_reflect_artifacts
from .stage_runner import StageRunner
from .workspace import HostCommandError, WorkspaceManager, WorktreeConflictError

LOGGER = logging.getLogger(__name__)

ReflectCallback = Callable[
    [ReadyTicket, RunRecord, Path, str, Optional[Path], list[str]],
    ReflectRecord,
]
HeartbeatFactory = Callable[[str], ContextManager[None]]
ConflictDecision = Literal["clean", "abort"]
ConflictResolver = Callable[[ReadyTicket, WorktreeInspection], ConflictDecision]


def _build_execute_prompt(
    *,
    ticket: ReadyTicket,
    spec_display_path: str,
    attempt: int,
    max_attempts: int,
    local_tickets_dir: Optional[str],
    prior_review_path: Optional[str],
    prior_review_summary: Optional[str],
    resuming: bool = False,
) -> str:
    lines = [
        f"You are running the AEGIS Execute stage (attempt {attempt} of {max_attempts}).",
        f"Ticket ID: {ticket.ticket_id}",
        f"Title: {ticket.title}",
        f"Linked Spec: {spec_display_path}",
        "",
        "Ticket Description:",
        ticket.body,
        "",
        "Rules:",
        "- Implement the Ticket using strict TDD (/tdd) and clean module seams (/codebase-design).",
        "- Run the relevant test suite and verify tests pass before returning.",
        "- Do NOT run git commit, git push, or modify git history; the host commits your changes.",
    ]
    if resuming:
        lines.append(
            f"- You are RESUMING a previously force-stopped run on branch '{ticket.branch}'. "
            "Inspect existing commits and uncommitted changes in this worktree and continue from where it left off."
        )
    if local_tickets_dir is not None:
        lines.append(
            f"- Do NOT create, modify, or delete any files inside '{local_tickets_dir}/' (read-only backlog)."
        )
    if prior_review_path is not None:
        lines.extend(
            [
                "",
                "Prior Quality Review Feedback (MUST address all blocking findings):",
                f"- Review report path: {prior_review_path}",
                f"- Summary: {prior_review_summary or '(see review report)'}",
            ]
        )
    lines.extend(
        [
            "",
            "Return ONLY valid JSON conforming to execute_result.schema.json.",
        ]
    )
    return "\n".join(lines)


def _build_quality_prompt(
    *,
    ticket: ReadyTicket,
    spec_display_path: str,
    base_ref: str,
    attempt: int,
    expected_review_path: str,
) -> str:
    lines = [
        f"You are running the zero-context AEGIS Quality review stage (attempt {attempt}).",
        f"Ticket ID: {ticket.ticket_id}",
        f"Title: {ticket.title}",
        f"Linked Spec: {spec_display_path}",
        f"Base Ref: {base_ref}",
        f"Expected Review Report Path: {expected_review_path}",
        "",
        "Ticket Description:",
        ticket.body,
        "",
        "Rules:",
        "- Perform an independent two-axis review (Standards + Security via /security-audit, and Spec fidelity via /code-review).",
        f"- Write your structured review report ONLY to '{expected_review_path}'.",
        "- Do NOT edit any other file, create extra files, create symlinks, or run git commit/push.",
        "- Set verdict='APPROVE' only when blocking_count == 0; set verdict='REQUEST_CHANGES' when blocking_count >= 1.",
        "",
        "Return ONLY valid JSON conforming to quality_verdict.schema.json.",
    ]
    return "\n".join(lines)


class TicketLifecycleOrchestrator:
    """Runs one claimed Ready Ticket through Execute -> Quality -> Retry Budget -> Reflect/Escalation."""

    def __init__(
        self,
        *,
        config: HarnessConfig,
        provider: BacklogProvider,
        workspace: WorkspaceManager,
        stage_runner: StageRunner,
        reflect_runner: Optional[ReflectCallback] = None,
        abort_event: Optional[threading.Event] = None,
        heartbeat_factory: Optional[HeartbeatFactory] = None,
        conflict_resolver: Optional[ConflictResolver] = None,
    ) -> None:
        self.config = config
        self.provider = provider
        self.workspace = workspace
        self.stage_runner = stage_runner
        self.reflect_runner = reflect_runner
        self.abort_event = abort_event
        self.heartbeat_factory = heartbeat_factory
        self.conflict_resolver = conflict_resolver

    def _is_aborted(self) -> bool:
        return self.abort_event is not None and self.abort_event.is_set()

    def _collect_review_paths(self, record: RunRecord) -> list[str]:
        paths: list[str] = []
        for attempt in record.attempts:
            if attempt.quality and attempt.quality.review_path:
                if attempt.quality.review_path not in paths:
                    paths.append(attempt.quality.review_path)
        return paths

    def _cleanup_temporary_reflect_artifacts(self, slug: str) -> None:
        lock_info = self.workspace.read_ticket_lock(slug)
        cleanup_temporary_reflect_artifacts(
            self.workspace,
            slug,
            reflect_worktree_path=lock_info.reflect_worktree_path if lock_info is not None else None,
            reflect_branch=lock_info.reflect_branch if lock_info is not None else None,
        )

    def _run_reflect_safely(
        self,
        *,
        ticket: ReadyTicket,
        record: RunRecord,
        run_record_path: Path,
        base_ref: str,
        worktree_path: Optional[Path],
    ) -> ReflectRecord:
        if self._is_aborted():
            self._cleanup_temporary_reflect_artifacts(ticket.slug)
            return ReflectRecord(status="warning", error=REASON_ABORTED_BY_USER)
        if self.reflect_runner is None:
            return ReflectRecord(status="skipped", summary="reflect_not_configured")
        try:
            review_paths = self._collect_review_paths(record)
            result = self.reflect_runner(
                ticket,
                record,
                run_record_path,
                base_ref,
                worktree_path,
                review_paths,
            )
        except Exception as exc:  # pragma: no cover - defensive non-fatal wrapper
            if self._is_aborted():
                self._cleanup_temporary_reflect_artifacts(ticket.slug)
                return ReflectRecord(status="warning", error=REASON_ABORTED_BY_USER)
            LOGGER.warning("Reflect raised unexpected exception for %s: %s", ticket.ticket_id, exc)
            return ReflectRecord(status="warning", error=str(exc))

        if self._is_aborted() and result.status != "completed":
            self._cleanup_temporary_reflect_artifacts(ticket.slug)
            result.status = "warning"
            result.error = REASON_ABORTED_BY_USER
        return result

    def _escalate(
        self,
        *,
        ticket: ReadyTicket,
        record: RunRecord,
        reason: str,
        base_ref: str,
        worktree_path: Optional[Path],
        error_detail: Optional[str] = None,
    ) -> RunRecord:
        """Execute deterministic Escalation sequence (Spec #5 Section 6)."""
        if error_detail and error_detail not in record.host_errors and reason in (
            REASON_HOST_COMMAND_FAILED,
            REASON_WORKTREE_CONFLICT,
        ):
            record.host_errors.append(error_detail)

        preserved_rel: Optional[str] = None
        if worktree_path is not None and worktree_path.exists():
            try:
                preserved_rel = worktree_path.relative_to(self.workspace.repo_root).as_posix()
            except ValueError:
                preserved_rel = str(worktree_path)

        record.final_status = "escalated"
        record.escalation_reason = reason
        record.preserved_worktree = preserved_rel

        eligible_for_reflect = reason in REFLECT_ELIGIBLE_ESCALATION_REASONS
        if eligible_for_reflect:
            record.reflect = ReflectRecord(status="pending")
        else:
            record.reflect = ReflectRecord(status="skipped", summary=f"skipped_for_{reason}")

        # Persist pre-reflect Run Record
        run_record_path = self.workspace.write_run_record(record)

        # Best-effort provider Escalation handoff
        review_paths = self._collect_review_paths(record)
        latest_review_path = review_paths[-1] if review_paths else None
        try:
            self.provider.escalate_ticket(
                ticket=ticket,
                reason=reason,
                run_record_path=run_record_path,
                worktree_path=worktree_path if worktree_path and worktree_path.exists() else None,
                pr_ref=record.pr_ref,
                latest_review_path=latest_review_path,
            )
        except Exception as exc:
            msg = f"Provider escalation handoff failed: {exc}"
            LOGGER.warning("%s (ticket=%s)", msg, ticket.ticket_id)
            record.host_errors.append(msg)

        # Run Reflect if eligible per Escalation Trigger Matrix
        if eligible_for_reflect:
            self.workspace.update_ticket_lock(
                ticket.slug,
                stage="reflect",
                heartbeat_at=utc_now_iso(),
            )
            record.reflect = self._run_reflect_safely(
                ticket=ticket,
                record=record,
                run_record_path=run_record_path,
                base_ref=base_ref,
                worktree_path=worktree_path,
            )

        record.finished_at = utc_now_iso()
        self.workspace.write_run_record(record)
        return record

    def _validate_quality_review_path(
        self,
        worktree_path: Path,
        review_path_raw: str,
    ) -> tuple[Optional[str], Optional[str]]:
        """Validate Quality `review_path` containment, non-symlink, and non-empty UTF-8 text.

        Returns `(normalized_posix_path, None)` on success or `(None, error_message)` on failure.
        """
        if not isinstance(review_path_raw, str) or not review_path_raw.strip():
            return None, "Quality review_path is empty."
        if "\\" in review_path_raw or os.path.isabs(review_path_raw) or Path(review_path_raw).is_absolute():
            return None, f"Quality review_path must be repo-relative POSIX path: {review_path_raw!r}"

        pure = PurePosixPath(review_path_raw)
        if not pure.parts or ".." in pure.parts or "." in pure.parts:
            return None, f"Quality review_path contains invalid path segments: {review_path_raw!r}"

        norm_rel = pure.as_posix()
        if not norm_rel.startswith("docs/reviews/"):
            return None, f"Quality review_path must live under 'docs/reviews/': {norm_rel!r}"

        target = worktree_path / norm_rel

        # Reject symlinks on target or any ancestor under worktree up to target
        check_path = worktree_path
        for part in pure.parts:
            check_path = check_path / part
            if os.path.islink(check_path):
                return None, f"Quality review_path or parent component is a symlink: {check_path}"

        wt_real = os.path.realpath(worktree_path)
        reviews_root_real = os.path.realpath(worktree_path / "docs" / "reviews")
        target_real = os.path.realpath(target)

        try:
            in_wt = os.path.commonpath([wt_real, reviews_root_real]) == wt_real
            in_reviews = os.path.commonpath([reviews_root_real, target_real]) == reviews_root_real
        except ValueError:
            return None, f"Quality review_path failed realpath containment: {norm_rel!r}"

        if not in_wt or not in_reviews or target_real == reviews_root_real:
            return None, f"Quality review_path escapes docs/reviews/: {norm_rel!r}"

        if not target.is_file():
            return None, f"Quality review_path does not exist as a regular file: {norm_rel!r}"

        try:
            content = target.read_bytes().decode("utf-8")
        except (OSError, UnicodeDecodeError) as exc:
            return None, f"Quality review_path is not valid UTF-8 text: {exc}"

        if not content.strip():
            return None, f"Quality review_path is empty: {norm_rel!r}"

        return norm_rel, None

    def _validate_execute_local_tickets_readonly(
        self,
        changed_entries: list[tuple[str, str]],
    ) -> Optional[str]:
        if self.config.provider != "local_markdown":
            return None
        prefix = PurePosixPath(self.config.local_tickets_dir).as_posix().strip("/")
        for _, rel_path in changed_entries:
            norm = PurePosixPath(rel_path).as_posix().strip("/")
            if norm == prefix or norm.startswith(prefix + "/"):
                return f"Execute modified read-only local_tickets_dir path: {rel_path!r}"
        return None

    def _stage_spec_if_needed(self, wt_path: Path, ticket: ReadyTicket) -> None:
        if ticket.spec_content is not None:
            self.workspace.stage_spec_content(wt_path, ticket.spec_content)
        elif ticket.spec_is_untracked:
            self.workspace.stage_untracked_spec(wt_path, self.workspace.repo_root / ticket.spec_path)

    @staticmethod
    def _parse_prior_resume_state(
        prior_record: Optional[dict[str, Any]],
        wt_path: Path,
        workspace: WorkspaceManager,
    ) -> dict[str, Any]:
        """Extract resume context (pr_ref, completed attempts, mid-Quality resume) from prior Run Record."""
        result: dict[str, Any] = {
            "pr_ref": None,
            "completed_attempts": [],
            "execute_conversation_ids": set(),
            "used_review_paths": set(),
            "prior_review_path": None,
            "prior_review_summary": None,
            "start_attempt": 1,
            "resume_quality_execute_rec": None,
        }
        if not isinstance(prior_record, dict):
            return result

        pr_ref = prior_record.get("pr_ref")
        if isinstance(pr_ref, str) and pr_ref.strip():
            result["pr_ref"] = pr_ref.strip()

        raw_attempts = prior_record.get("attempts")
        if not isinstance(raw_attempts, list) or not raw_attempts:
            return result

        completed_attempts: list[AttemptRecord] = []
        exec_conv_ids: set[str] = set()
        used_reviews: set[str] = set()
        prior_review_path: Optional[str] = None
        prior_review_summary: Optional[str] = None
        resume_quality_exec: Optional[ExecuteRecord] = None

        for idx, raw in enumerate(raw_attempts):
            if not isinstance(raw, dict):
                continue
            att_num = raw.get("attempt")
            if not isinstance(att_num, int) or att_num < 1:
                continue
            raw_exec = raw.get("execute")
            raw_qual = raw.get("quality")

            exec_rec: Optional[ExecuteRecord] = None
            if isinstance(raw_exec, dict):
                cid = raw_exec.get("conversation_id")
                if isinstance(cid, str) and cid.strip():
                    exec_conv_ids.add(cid.strip())
                exec_rec = ExecuteRecord(
                    status=raw_exec.get("status"),
                    commit_sha=raw_exec.get("commit_sha"),
                    commit_message=raw_exec.get("commit_message"),
                    tests_command=raw_exec.get("tests_command"),
                    tests_passed=raw_exec.get("tests_passed"),
                    summary=raw_exec.get("summary"),
                    conversation_id=raw_exec.get("conversation_id"),
                    duration_seconds=float(raw_exec.get("duration_seconds") or 0.0),
                    num_turns=int(raw_exec.get("num_turns") or 0),
                    usage=dict(raw_exec.get("usage") or {}),
                    error=raw_exec.get("error"),
                )

            qual_rec: Optional[QualityRecord] = None
            if isinstance(raw_qual, dict) and raw_qual.get("verdict") in ("APPROVE", "REQUEST_CHANGES"):
                rp = raw_qual.get("review_path")
                if isinstance(rp, str) and rp.strip():
                    used_reviews.add(rp.strip())
                    prior_review_path = rp.strip()
                    prior_review_summary = raw_qual.get("summary")
                qual_rec = QualityRecord(
                    verdict=raw_qual.get("verdict"),
                    blocking_count=raw_qual.get("blocking_count"),
                    review_path=raw_qual.get("review_path"),
                    commit_sha=raw_qual.get("commit_sha"),
                    summary=raw_qual.get("summary"),
                    conversation_id=raw_qual.get("conversation_id"),
                    duration_seconds=float(raw_qual.get("duration_seconds") or 0.0),
                    num_turns=int(raw_qual.get("num_turns") or 0),
                    usage=dict(raw_qual.get("usage") or {}),
                    error=raw_qual.get("error"),
                )
                completed_attempts.append(AttemptRecord(attempt=att_num, execute=exec_rec, quality=qual_rec))
                continue

            # Last incomplete attempt: check if Execute already committed and worktree is clean at that HEAD
            is_last = idx == len(raw_attempts) - 1
            if (
                is_last
                and exec_rec is not None
                and isinstance(exec_rec.commit_sha, str)
                and exec_rec.commit_sha.strip()
                and exec_rec.status == "completed"
                and exec_rec.tests_passed is True
            ):
                try:
                    cur_head = workspace.get_head_sha(wt_path)
                    dirty = workspace.get_status_porcelain(wt_path)
                    if cur_head == exec_rec.commit_sha.strip() and not dirty:
                        resume_quality_exec = exec_rec
                except HostCommandError:
                    pass

        result["completed_attempts"] = completed_attempts
        result["execute_conversation_ids"] = exec_conv_ids
        result["used_review_paths"] = used_reviews
        result["prior_review_path"] = prior_review_path
        result["prior_review_summary"] = prior_review_summary
        result["start_attempt"] = len(completed_attempts) + 1
        result["resume_quality_execute_rec"] = resume_quality_exec
        return result

    def run_ticket(self, ticket: ReadyTicket, base_ref: str) -> RunRecord:
        record = RunRecord(
            ticket_id=ticket.ticket_id,
            slug=ticket.slug,
            provider=self.provider.name,
            spec=ticket.spec_path,
            branch=ticket.branch,
            final_status="in_progress",
            started_at=utc_now_iso(),
        )

        # 1. Acquire atomic per-Ticket lockfile (O_CREAT | O_EXCL) BEFORE touching any Run Record
        now = utc_now_iso()
        lock_info = LockInfo(
            pid=os.getpid(),
            ticket_id=ticket.ticket_id,
            slug=ticket.slug,
            stage="init",
            attempt=0,
            started_at=now,
            heartbeat_at=now,
            worktree_path=None,
            branch=ticket.branch,
        )
        self.workspace.acquire_ticket_lock(lock_info)

        wt_path: Optional[Path] = None
        resume_state: Optional[dict[str, Any]] = None
        try:
            # 2. Fast pre-check of existing worktree/branch BEFORE archiving, claiming, or mutating
            prior_record = (
                self.workspace.read_run_record(ticket.slug)
                if ticket.reentry_mode == "resume"
                else None
            )

            if ticket.reentry_mode != "resume":
                inspection = self.workspace.inspect_existing_worktree(
                    ticket.slug,
                    ticket.branch,
                    base_ref,
                )
                if inspection.exists:
                    if ticket.reentry_mode == "escalated" and not inspection.has_changes:
                        # Clean escalated leftover with nothing to lose -> auto-clean safely
                        self.workspace.clean_worktree_and_branch(ticket.slug, ticket.branch)
                    else:
                        decision: ConflictDecision = (
                            self.conflict_resolver(ticket, inspection)
                            if self.conflict_resolver is not None
                            else "abort"
                        )
                        if decision == "clean":
                            self.workspace.clean_worktree_and_branch(ticket.slug, ticket.branch)
                        else:
                            self.workspace.archive_run_record(ticket.slug)
                            return self._escalate(
                                ticket=ticket,
                                record=record,
                                reason=REASON_WORKTREE_CONFLICT,
                                base_ref=base_ref,
                                worktree_path=inspection.worktree_path,
                                error_detail=inspection.summary,
                            )

            # 3. Archive any prior Run Record only after owning lock & passing pre-check
            self.workspace.archive_run_record(ticket.slug)

            # Claim Ticket in provider
            try:
                self.provider.claim_ticket(ticket)
            except HostCommandError as exc:
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_HOST_COMMAND_FAILED,
                    base_ref=base_ref,
                    worktree_path=None,
                    error_detail=str(exc),
                )

            try:
                if ticket.reentry_mode == "resume":
                    wt_path = self.workspace.ensure_resume_worktree(
                        ticket.slug, ticket.branch, base_ref
                    )
                    resume_state = self._parse_prior_resume_state(
                        prior_record, wt_path, self.workspace
                    )
                    if resume_state.get("pr_ref"):
                        record.pr_ref = resume_state["pr_ref"]
                    if resume_state.get("completed_attempts"):
                        record.attempts.extend(resume_state["completed_attempts"])
                else:
                    wt_path = self.workspace.create_worktree(ticket.slug, ticket.branch, base_ref)
            except WorktreeConflictError as exc:
                existing_wt = self.workspace.worktree_path(ticket.slug)
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_WORKTREE_CONFLICT,
                    base_ref=base_ref,
                    worktree_path=existing_wt if existing_wt.exists() else None,
                    error_detail=str(exc),
                )
            except HostCommandError as exc:
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_HOST_COMMAND_FAILED,
                    base_ref=base_ref,
                    worktree_path=None,
                    error_detail=str(exc),
                )

            wt_rel = wt_path.relative_to(self.workspace.repo_root).as_posix()
            self.workspace.update_ticket_lock(
                ticket.slug,
                worktree_path=wt_rel,
                heartbeat_at=utc_now_iso(),
            )
            self.workspace.write_run_record(record)

            hb_ctx = (
                self.heartbeat_factory(ticket.slug)
                if self.heartbeat_factory is not None
                else nullcontext()
            )
            with hb_ctx:
                return self._run_attempts_loop(
                    ticket,
                    record,
                    base_ref,
                    wt_path,
                    resume_state=resume_state,
                )
        finally:
            self.workspace.release_ticket_lock(ticket.slug)

    def _run_attempts_loop(
        self,
        ticket: ReadyTicket,
        record: RunRecord,
        base_ref: str,
        wt_path: Path,
        *,
        resume_state: Optional[dict[str, Any]] = None,
    ) -> RunRecord:
        max_attempts = self.config.retry_budget + 1
        execute_conversation_ids: set[str] = (
            set(resume_state["execute_conversation_ids"]) if resume_state else set()
        )
        used_review_paths: set[str] = (
            set(resume_state["used_review_paths"]) if resume_state else set()
        )
        prior_review_path: Optional[str] = (
            resume_state["prior_review_path"] if resume_state else None
        )
        prior_review_summary: Optional[str] = (
            resume_state["prior_review_summary"] if resume_state else None
        )
        start_attempt = int(resume_state["start_attempt"]) if resume_state else 1
        if start_attempt > max_attempts:
            start_attempt = max_attempts
        resume_quality_exec: Optional[ExecuteRecord] = (
            resume_state["resume_quality_execute_rec"] if resume_state else None
        )

        prompt_spec_path = (
            ".aegis/ticket-context/spec.md"
            if (ticket.spec_is_untracked or ticket.spec_content is not None)
            else ticket.spec_path
        )

        for attempt_num in range(start_attempt, max_attempts + 1):
            if self._is_aborted():
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_ABORTED_BY_USER,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )

            attempt_rec = AttemptRecord(attempt=attempt_num)
            record.attempts.append(attempt_rec)

            # ===================== EXECUTE STAGE =====================
            if attempt_num == start_attempt and resume_quality_exec is not None:
                # Resuming directly into Quality because prior Execute already committed cleanly
                attempt_rec.execute = resume_quality_exec
                resume_quality_exec = None
            else:
                self.workspace.update_ticket_lock(
                    ticket.slug,
                    stage="execute",
                    attempt=attempt_num,
                    heartbeat_at=utc_now_iso(),
                )
                pre_execute_head = self.workspace.get_head_sha(wt_path)
                execute_prompt = _build_execute_prompt(
                    ticket=ticket,
                    spec_display_path=prompt_spec_path,
                    attempt=attempt_num,
                    max_attempts=max_attempts,
                    local_tickets_dir=(
                        self.config.local_tickets_dir
                        if self.config.provider == "local_markdown"
                        else None
                    ),
                    prior_review_path=prior_review_path,
                    prior_review_summary=prior_review_summary,
                    resuming=(ticket.reentry_mode == "resume" and attempt_num == start_attempt),
                )

                self._stage_spec_if_needed(wt_path, ticket)
                try:
                    exec_outcome = self.stage_runner.run_stage(
                        stage="execute",
                        worktree_path=wt_path,
                        prompt=execute_prompt,
                        timeout_str=self.config.timeouts.execute,
                        sandboxed=not self.config.allow_network_in_execute,
                    )
                finally:
                    self.workspace.cleanup_ticket_context(wt_path)

                exec_rec = ExecuteRecord(
                    conversation_id=exec_outcome.conversation_id,
                    duration_seconds=exec_outcome.duration_seconds,
                    num_turns=exec_outcome.num_turns,
                    usage=exec_outcome.usage,
                    error=exec_outcome.error,
                )
                attempt_rec.execute = exec_rec

                if self._is_aborted():
                    return self._escalate(
                        ticket=ticket,
                        record=record,
                        reason=REASON_ABORTED_BY_USER,
                        base_ref=base_ref,
                        worktree_path=wt_path,
                    )

                if not exec_outcome.ok or exec_outcome.structured_output is None:
                    return self._escalate(
                        ticket=ticket,
                        record=record,
                        reason=exec_outcome.classification,
                        base_ref=base_ref,
                        worktree_path=wt_path,
                    )

                assert exec_outcome.conversation_id is not None
                execute_conversation_ids.add(exec_outcome.conversation_id)

                out = exec_outcome.structured_output
                exec_rec.status = out["status"]
                exec_rec.commit_message = out["commit_message"]
                exec_rec.tests_command = out["tests_command"]
                exec_rec.tests_passed = out["tests_passed"]
                exec_rec.summary = out["summary"]

                # Step 1: Short-circuit blocked / tests_passed=False BEFORE diff/commit checks
                if out["status"] == "blocked" or out["tests_passed"] is False:
                    exec_rec.error = (
                        f"Execute did not complete cleanly: status={out['status']!r}, "
                        f"tests_passed={out['tests_passed']!r}"
                    )
                    return self._escalate(
                        ticket=ticket,
                        record=record,
                        reason=REASON_EXECUTE_FAILED,
                        base_ref=base_ref,
                        worktree_path=wt_path,
                    )

                # Step 2: Non-empty commit_message & tests_command + HEAD unchanged
                commit_msg = out["commit_message"]
                tests_cmd = out["tests_command"]
                if not isinstance(commit_msg, str) or not commit_msg.strip():
                    exec_rec.error = "Execute returned status='completed' with empty/null commit_message."
                    return self._escalate(
                        ticket=ticket,
                        record=record,
                        reason=REASON_INVALID_STAGE_OUTPUT,
                        base_ref=base_ref,
                        worktree_path=wt_path,
                    )
                if not isinstance(tests_cmd, str) or not tests_cmd.strip():
                    exec_rec.error = "Execute returned status='completed' with empty/null tests_command."
                    return self._escalate(
                        ticket=ticket,
                        record=record,
                        reason=REASON_INVALID_STAGE_OUTPUT,
                        base_ref=base_ref,
                        worktree_path=wt_path,
                    )

                if self.workspace.get_head_sha(wt_path) != pre_execute_head:
                    exec_rec.error = "Execute unexpectedly created or altered git commits (HEAD changed)."
                    return self._escalate(
                        ticket=ticket,
                        record=record,
                        reason=REASON_INVALID_STAGE_OUTPUT,
                        base_ref=base_ref,
                        worktree_path=wt_path,
                    )

                # Step 3: Non-empty diff check (including retries k >= 2 and untracked files)
                changed_entries = self.workspace.get_status_porcelain(wt_path)
                if not changed_entries:
                    exec_rec.error = f"Execute attempt {attempt_num} produced zero file changes."
                    return self._escalate(
                        ticket=ticket,
                        record=record,
                        reason=REASON_INVALID_STAGE_OUTPUT,
                        base_ref=base_ref,
                        worktree_path=wt_path,
                    )

                # Step 4: Read-only Local Markdown guard
                readonly_err = self._validate_execute_local_tickets_readonly(changed_entries)
                if readonly_err is not None:
                    exec_rec.error = readonly_err
                    return self._escalate(
                        ticket=ticket,
                        record=record,
                        reason=REASON_INVALID_STAGE_OUTPUT,
                        base_ref=base_ref,
                        worktree_path=wt_path,
                    )

                # Step 5: Host commit + optional push / Draft PR
                try:
                    commit_sha = self.workspace.stage_and_commit(wt_path, commit_msg.strip())
                    exec_rec.commit_sha = commit_sha
                    if self.provider.supports_remote_push:
                        self.workspace.push_branch(wt_path, ticket.branch)
                        pr_ref = self.provider.publish_draft_pr(
                            ticket=ticket,
                            branch=ticket.branch,
                            base_branch=self.config.base_branch,
                            attempt_summary=out["summary"],
                        )
                        if pr_ref is not None:
                            record.pr_ref = pr_ref
                except HostCommandError as exc:
                    exec_rec.error = str(exc)
                    reason = REASON_ABORTED_BY_USER if self._is_aborted() else REASON_HOST_COMMAND_FAILED
                    return self._escalate(
                        ticket=ticket,
                        record=record,
                        reason=reason,
                        base_ref=base_ref,
                        worktree_path=wt_path,
                        error_detail=str(exc),
                    )

                self.workspace.write_run_record(record)

            # ===================== QUALITY STAGE =====================
            if self._is_aborted():
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_ABORTED_BY_USER,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )

            self.workspace.update_ticket_lock(
                ticket.slug,
                stage="quality",
                attempt=attempt_num,
                heartbeat_at=utc_now_iso(),
            )
            pre_quality_head = self.workspace.get_head_sha(wt_path)
            expected_review_path = (
                f"docs/reviews/{utc_date_str()}_{ticket.slug}_attempt-{attempt_num}_review.md"
            )
            quality_prompt = _build_quality_prompt(
                ticket=ticket,
                spec_display_path=prompt_spec_path,
                base_ref=base_ref,
                attempt=attempt_num,
                expected_review_path=expected_review_path,
            )

            self._stage_spec_if_needed(wt_path, ticket)
            try:
                qual_outcome = self.stage_runner.run_stage(
                    stage="quality",
                    worktree_path=wt_path,
                    prompt=quality_prompt,
                    timeout_str=self.config.timeouts.quality,
                    sandboxed=True,
                )
            finally:
                self.workspace.cleanup_ticket_context(wt_path)

            qual_rec = QualityRecord(
                conversation_id=qual_outcome.conversation_id,
                duration_seconds=qual_outcome.duration_seconds,
                num_turns=qual_outcome.num_turns,
                usage=qual_outcome.usage,
                error=qual_outcome.error,
            )
            attempt_rec.quality = qual_rec

            if self._is_aborted():
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_ABORTED_BY_USER,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )

            if not qual_outcome.ok or qual_outcome.structured_output is None:
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=qual_outcome.classification,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )

            q_out = qual_outcome.structured_output
            qual_rec.verdict = q_out["verdict"]
            qual_rec.blocking_count = q_out["blocking_count"]
            qual_rec.review_path = q_out["review_path"]
            qual_rec.summary = q_out["summary"]

            # Quality Check 1: Zero-context isolation proof (distinct conversation_id vs all Execute attempts)
            if qual_outcome.conversation_id in execute_conversation_ids:
                qual_rec.error = (
                    f"Quality reused Execute conversation_id {qual_outcome.conversation_id!r}."
                )
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_INVALID_STAGE_OUTPUT,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )

            # Quality Check 2: No commits created
            if self.workspace.get_head_sha(wt_path) != pre_quality_head:
                qual_rec.error = "Quality unexpectedly created or altered git commits (HEAD changed)."
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_INVALID_STAGE_OUTPUT,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )

            # Quality Check 3: Path & symlink containment + non-empty UTF-8
            norm_review_path, path_err = self._validate_quality_review_path(
                wt_path,
                q_out["review_path"],
            )
            if path_err is not None or norm_review_path is None:
                qual_rec.error = path_err
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_INVALID_STAGE_OUTPUT,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )
            if norm_review_path in used_review_paths:
                qual_rec.error = (
                    f"Quality reused prior attempt review_path {norm_review_path!r}."
                )
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_INVALID_STAGE_OUTPUT,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )
            qual_rec.review_path = norm_review_path

            # Quality Check 4: Strict single-file write boundary matching review_path
            q_changed = self.workspace.get_status_porcelain(wt_path)
            if (
                len(q_changed) != 1
                or PurePosixPath(q_changed[0][1]).as_posix() != norm_review_path
                or "D" in q_changed[0][0]
                or "R" in q_changed[0][0]
                or "C" in q_changed[0][0]
            ):
                qual_rec.error = (
                    f"Quality must modify/create exactly one file matching {norm_review_path!r}; "
                    f"git status reported: {q_changed!r}"
                )
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_INVALID_STAGE_OUTPUT,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )

            # Quality Check 5: Verdict / blocking_count consistency
            verdict = q_out["verdict"]
            blocking_count = q_out["blocking_count"]
            if verdict == "APPROVE" and blocking_count != 0:
                qual_rec.error = (
                    f"Contradictory Quality output: verdict='APPROVE' with blocking_count={blocking_count}."
                )
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_INVALID_STAGE_OUTPUT,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )
            if verdict == "REQUEST_CHANGES" and blocking_count < 1:
                qual_rec.error = (
                    f"Contradictory Quality output: verdict='REQUEST_CHANGES' with blocking_count={blocking_count}."
                )
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_INVALID_STAGE_OUTPUT,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )

            # Quality Step 7: Host commit review report (+ push on remote providers)
            try:
                review_commit_sha = self.workspace.stage_and_commit(
                    wt_path,
                    f"docs(review): {ticket.slug} attempt {attempt_num}",
                    paths=[norm_review_path],
                )
                qual_rec.commit_sha = review_commit_sha
                if self.provider.supports_remote_push:
                    self.workspace.push_branch(wt_path, ticket.branch)
            except HostCommandError as exc:
                qual_rec.error = str(exc)
                reason = REASON_ABORTED_BY_USER if self._is_aborted() else REASON_HOST_COMMAND_FAILED
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=reason,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                    error_detail=str(exc),
                )

            self.workspace.write_run_record(record)

            # ===================== VERDICT ROUTING =====================
            if verdict == "APPROVE":
                try:
                    self.provider.mark_ready_for_human(
                        ticket=ticket,
                        pr_ref=record.pr_ref,
                        branch=ticket.branch,
                        head_sha=review_commit_sha,
                        review_path=norm_review_path,
                        attempt=attempt_num,
                        max_attempts=max_attempts,
                        summary=q_out["summary"],
                    )
                except HostCommandError as exc:
                    reason = REASON_ABORTED_BY_USER if self._is_aborted() else REASON_HOST_COMMAND_FAILED
                    return self._escalate(
                        ticket=ticket,
                        record=record,
                        reason=reason,
                        base_ref=base_ref,
                        worktree_path=wt_path,
                        error_detail=str(exc),
                    )

                record.final_status = "ready_for_human_merge"
                record.escalation_reason = None
                record.preserved_worktree = None
                record.reflect = ReflectRecord(status="pending")
                run_record_path = self.workspace.write_run_record(record)

                self.workspace.update_ticket_lock(
                    ticket.slug,
                    stage="reflect",
                    attempt=attempt_num,
                    heartbeat_at=utc_now_iso(),
                )
                record.reflect = self._run_reflect_safely(
                    ticket=ticket,
                    record=record,
                    run_record_path=run_record_path,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )

                record.finished_at = utc_now_iso()
                self.workspace.write_run_record(record)

                # Cleanup Ticket worktree (and local branch only after remote push)
                self.workspace.remove_worktree(wt_path)
                if self.provider.supports_remote_push:
                    self.workspace.delete_branch(ticket.branch)
                return record

            # REQUEST_CHANGES
            used_review_paths.add(norm_review_path)
            prior_review_path = norm_review_path
            prior_review_summary = q_out["summary"]
            if attempt_num == max_attempts:
                return self._escalate(
                    ticket=ticket,
                    record=record,
                    reason=REASON_RETRY_BUDGET_EXHAUSTED,
                    base_ref=base_ref,
                    worktree_path=wt_path,
                )

        # Unreachable because loop returns on APPROVE or final REQUEST_CHANGES
        return self._escalate(
            ticket=ticket,
            record=record,
            reason=REASON_RETRY_BUDGET_EXHAUSTED,
            base_ref=base_ref,
            worktree_path=wt_path,
        )
