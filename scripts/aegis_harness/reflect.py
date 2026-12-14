"""ReflectRunner: automated per-cycle Reflect stage with no-op suppression and non-fatal safety."""

from __future__ import annotations

import logging
import os
from pathlib import Path, PurePosixPath
import re
import threading
from typing import Optional

from .config import HarnessConfig
from .models import (
    REASON_ABORTED_BY_USER,
    ReadyTicket,
    ReflectRecord,
    RunRecord,
    utc_now_iso,
    utc_timestamp_compact,
)
from .providers import BacklogProvider
from .stage_runner import StageRunner
from .workspace import WorkspaceManager

LOGGER = logging.getLogger(__name__)


def _resolve_repo_path(repo_root: Path, raw_path: Optional[str]) -> Optional[Path]:
    if not raw_path:
        return None
    candidate = Path(raw_path)
    return candidate if candidate.is_absolute() else (repo_root / candidate)


def cleanup_temporary_reflect_artifacts(
    workspace: WorkspaceManager,
    slug: str,
    *,
    reflect_worktree_path: Optional[str] = None,
    reflect_branch: Optional[str] = None,
) -> None:
    """Remove any temporary Reflect worktree and temporary/unmatched `aegis/reflect-<slug>-*` branch."""
    wt_candidate = (
        _resolve_repo_path(workspace.repo_root, reflect_worktree_path)
        or (workspace.worktrees_dir / f"reflect-{slug}")
    )
    branch_to_delete = reflect_branch

    if wt_candidate.exists():
        if not branch_to_delete:
            res = workspace.run_git(
                ["rev-parse", "--abbrev-ref", "HEAD"],
                cwd=wt_candidate,
                check=False,
            )
            if res.returncode == 0:
                detected = res.stdout.strip()
                if detected.startswith("aegis/reflect-"):
                    branch_to_delete = detected
        workspace.remove_worktree(wt_candidate)

    if branch_to_delete:
        if workspace.branch_exists(branch_to_delete):
            workspace.delete_branch(branch_to_delete)
        return

    # Fallback for crash/abort before reflect_branch was recorded in lock:
    # delete any local `aegis/reflect-<slug>-*` branch not already preserved in state.json.
    list_res = workspace.run_git(
        [
            "for-each-ref",
            "--format=%(refname:short)",
            f"refs/heads/aegis/reflect-{slug}-*",
        ],
        check=False,
    )
    if list_res.returncode != 0 or not list_res.stdout.strip():
        return

    state = workspace.read_state_readonly()
    preserved_branches: set[str] = set()
    tickets_map = state.get("tickets")
    if isinstance(tickets_map, dict):
        for entry in tickets_map.values():
            if isinstance(entry, dict):
                rb = entry.get("reflect_branch")
                if isinstance(rb, str) and rb.strip():
                    preserved_branches.add(rb.strip())

    for line in list_res.stdout.splitlines():
        candidate = line.strip()
        if candidate and candidate not in preserved_branches:
            workspace.delete_branch(candidate)


def _build_reflect_prompt(
    *,
    ticket: ReadyTicket,
    record: RunRecord,
    staged_review_names: list[str],
) -> str:
    lines = [
        "You are running the automated per-cycle AEGIS Reflect stage (/retro retrospective).",
        f"Ticket ID: {ticket.ticket_id}",
        f"Ticket Slug: {ticket.slug}",
        f"Cycle Outcome: {record.final_status}",
    ]
    if record.escalation_reason:
        lines.append(f"Escalation Reason: {record.escalation_reason}")
    lines.extend(
        [
            "",
            "Staged Inputs (read-only context inside this worktree):",
            "- .aegis/reflect-input/run_record.json",
        ]
    )
    if staged_review_names:
        for name in staged_review_names:
            lines.append(f"- .aegis/reflect-input/reviews/{name}")
    else:
        lines.append("- (no review reports produced in this cycle)")

    lines.extend(
        [
            "",
            "Rules:",
            "- Inspect .aegis/reflect-input/run_record.json and any staged review reports.",
            "- Propose concrete, high-leverage edits to steering rules (AGENTS.md), skills (.agents/skills/), docs, or checks ONLY when justified by recurring friction, review findings, or failures.",
            "- If concrete edits are warranted: edit the repository files directly, set changes_proposed=true, provide a non-empty commit_message, list files_changed, and summarize the learnings.",
            '- If no repository changes are needed: leave all files untouched, set changes_proposed=false, commit_message=null, files_changed=[], and summary="no changes proposed".',
            "- Do NOT run git commit, git push, or modify .aegis/; the Python host validates and commits your edits.",
            "",
            "Return ONLY valid JSON conforming to reflect_result.schema.json.",
        ]
    )
    return "\n".join(lines)


class ReflectRunner:
    """Executes the sandboxed Reflect stage in an isolated temporary worktree.

    Satisfies the `ReflectCallback` contract (`__call__`). All failures are
    strictly non-fatal and returned as `ReflectRecord(status="warning", error=...)`
    after cleaning up temporary reflect artifacts.
    """

    def __init__(
        self,
        *,
        config: HarnessConfig,
        provider: BacklogProvider,
        workspace: WorkspaceManager,
        stage_runner: StageRunner,
        abort_event: Optional[threading.Event] = None,
    ) -> None:
        self.config = config
        self.provider = provider
        self.workspace = workspace
        self.stage_runner = stage_runner
        self.abort_event = abort_event

    def _is_aborted(self) -> bool:
        return self.abort_event is not None and self.abort_event.is_set()

    def _allocate_reflect_branch(self, slug: str) -> str:
        ts = utc_timestamp_compact()
        base_name = f"aegis/reflect-{slug}-{ts}"
        candidate = base_name
        counter = 1
        while self.workspace.branch_exists(candidate):
            candidate = f"{base_name}-{counter}"
            counter += 1
        return candidate

    def _collect_safe_review_files(
        self,
        ticket: ReadyTicket,
        ticket_worktree_path: Optional[Path],
        review_paths: list[str],
    ) -> list[Path]:
        """Resolve Ticket review reports safely inside `<ticket_worktree>/docs/reviews/`."""
        if ticket_worktree_path is None or not ticket_worktree_path.is_dir():
            return []

        reviews_root = ticket_worktree_path / "docs" / "reviews"
        if not reviews_root.is_dir() or os.path.islink(reviews_root):
            return []

        wt_real = os.path.realpath(ticket_worktree_path)
        reviews_root_real = os.path.realpath(reviews_root)
        try:
            if os.path.commonpath([wt_real, reviews_root_real]) != wt_real:
                return []
        except ValueError:
            return []

        candidates: list[Path] = []
        seen_real: set[str] = set()

        def _try_add(rel_posix: str) -> None:
            if "\\" in rel_posix or os.path.isabs(rel_posix):
                return
            pure = PurePosixPath(rel_posix)
            if not pure.parts or ".." in pure.parts or "." in pure.parts:
                return
            norm = pure.as_posix()
            if not norm.startswith("docs/reviews/"):
                return
            check_path = ticket_worktree_path
            for part in pure.parts:
                check_path = check_path / part
                if os.path.islink(check_path):
                    return
            target = ticket_worktree_path / norm
            if not target.is_file():
                return
            target_real = os.path.realpath(target)
            try:
                if os.path.commonpath([reviews_root_real, target_real]) != reviews_root_real:
                    return
            except ValueError:
                return
            if target_real == reviews_root_real or target_real in seen_real:
                return
            seen_real.add(target_real)
            candidates.append(target)

        for rel in review_paths:
            if isinstance(rel, str) and rel.strip():
                _try_add(rel.strip())

        # Also pick up any review report files for this Ticket's slug under docs/reviews/
        slug_pattern = re.compile(rf"(?:^|_){re.escape(ticket.slug)}(?:_|\.|$)")
        try:
            for entry in sorted(reviews_root.iterdir()):
                if (
                    entry.is_file()
                    and not os.path.islink(entry)
                    and slug_pattern.search(entry.name) is not None
                ):
                    _try_add(f"docs/reviews/{entry.name}")
        except OSError:
            pass

        return candidates

    def _clear_lock_reflect_fields(self, slug: str) -> None:
        try:
            self.workspace.update_ticket_lock(
                slug,
                reflect_worktree_path=None,
                reflect_branch=None,
                heartbeat_at=utc_now_iso(),
            )
        except OSError:
            pass

    def _cleanup_artifacts(
        self,
        *,
        slug: str,
        reflect_wt: Optional[Path],
        reflect_branch: Optional[str],
        delete_branch: bool,
    ) -> None:
        if reflect_wt is not None:
            try:
                self.workspace.cleanup_reflect_inputs(reflect_wt)
            except OSError:
                pass
            try:
                self.workspace.remove_worktree(reflect_wt)
            except Exception as exc:  # pragma: no cover - defensive
                LOGGER.warning("Failed to remove reflect worktree %s: %s", reflect_wt, exc)
        if delete_branch and reflect_branch:
            try:
                if self.workspace.branch_exists(reflect_branch):
                    self.workspace.delete_branch(reflect_branch)
            except Exception as exc:  # pragma: no cover - defensive
                LOGGER.warning("Failed to delete reflect branch %s: %s", reflect_branch, exc)
        self._clear_lock_reflect_fields(slug)

    def __call__(
        self,
        ticket: ReadyTicket,
        record: RunRecord,
        run_record_path: Path,
        base_ref: str,
        ticket_worktree_path: Optional[Path],
        review_paths: list[str],
    ) -> ReflectRecord:
        return self.run(
            ticket=ticket,
            record=record,
            run_record_path=run_record_path,
            base_ref=base_ref,
            ticket_worktree_path=ticket_worktree_path,
            review_paths=review_paths,
        )

    def run(
        self,
        *,
        ticket: ReadyTicket,
        record: RunRecord,
        run_record_path: Path,
        base_ref: str,
        ticket_worktree_path: Optional[Path],
        review_paths: list[str],
    ) -> ReflectRecord:
        """Run the Reflect stage end-to-end; never raises to callers."""
        if self._is_aborted():
            return ReflectRecord(status="warning", error=REASON_ABORTED_BY_USER)

        reflect_slug = f"reflect-{ticket.slug}"
        reflect_wt: Optional[Path] = None
        reflect_branch: Optional[str] = None
        delete_branch_in_cleanup = True

        conv_id: Optional[str] = None
        duration_seconds = 0.0
        num_turns = 0
        usage: dict[str, object] = {}

        try:
            reflect_branch = self._allocate_reflect_branch(ticket.slug)
            reflect_wt = self.workspace.create_worktree(reflect_slug, reflect_branch, base_ref)
            try:
                reflect_wt_rel = reflect_wt.relative_to(self.workspace.repo_root).as_posix()
            except ValueError:
                reflect_wt_rel = str(reflect_wt)

            self.workspace.update_ticket_lock(
                ticket.slug,
                stage="reflect",
                reflect_worktree_path=reflect_wt_rel,
                reflect_branch=reflect_branch,
                heartbeat_at=utc_now_iso(),
            )

            pre_reflect_head = self.workspace.get_head_sha(reflect_wt)

            # Stage pre-reflect Run Record + Ticket review reports into gitignored .aegis/reflect-input/
            safe_reviews = self._collect_safe_review_files(
                ticket, ticket_worktree_path, review_paths
            )
            self.workspace.stage_reflect_inputs(reflect_wt, run_record_path, safe_reviews)
            staged_review_names = [p.name for p in safe_reviews]

            prompt = _build_reflect_prompt(
                ticket=ticket,
                record=record,
                staged_review_names=staged_review_names,
            )

            try:
                outcome = self.stage_runner.run_stage(
                    stage="reflect",
                    worktree_path=reflect_wt,
                    prompt=prompt,
                    timeout_str=self.config.timeouts.reflect,
                    sandboxed=True,
                )
            finally:
                # Defense-in-depth: ALWAYS delete staged inputs before git status / git add -A
                self.workspace.cleanup_reflect_inputs(reflect_wt)

            conv_id = outcome.conversation_id
            duration_seconds = outcome.duration_seconds
            num_turns = outcome.num_turns
            usage = dict(outcome.usage)

            if self._is_aborted():
                return ReflectRecord(
                    status="warning",
                    conversation_id=conv_id,
                    duration_seconds=duration_seconds,
                    num_turns=num_turns,
                    usage=usage,
                    error=REASON_ABORTED_BY_USER,
                )

            if not outcome.ok or outcome.structured_output is None:
                return ReflectRecord(
                    status="warning",
                    conversation_id=conv_id,
                    duration_seconds=duration_seconds,
                    num_turns=num_turns,
                    usage=usage,
                    error=outcome.error or f"Reflect stage failed ({outcome.classification}).",
                )

            # Reject unexpected agent commits inside the reflect worktree
            if self.workspace.get_head_sha(reflect_wt) != pre_reflect_head:
                return ReflectRecord(
                    status="warning",
                    conversation_id=conv_id,
                    duration_seconds=duration_seconds,
                    num_turns=num_turns,
                    usage=usage,
                    error="Reflect unexpectedly created or altered git commits (HEAD changed).",
                )

            out = outcome.structured_output
            changes_proposed = bool(out["changes_proposed"])
            commit_message = out["commit_message"]
            summary = str(out["summary"]).strip()

            changed_entries = self.workspace.get_status_porcelain(reflect_wt)

            # Reject any Reflect edits inside .aegis/ (including tracked .aegis/harness.json)
            for _, rel_path in changed_entries:
                norm_path = PurePosixPath(rel_path).as_posix().strip("/")
                if norm_path == ".aegis" or norm_path.startswith(".aegis/"):
                    return ReflectRecord(
                        status="warning",
                        changes_proposed=False,
                        commit_sha=None,
                        files_changed=[],
                        draft_pr_ref=None,
                        reflect_branch=None,
                        conversation_id=conv_id,
                        duration_seconds=duration_seconds,
                        num_turns=num_turns,
                        usage=usage,
                        error=f"Reflect modified forbidden .aegis/ path: {rel_path!r}",
                    )

            # No-op suppression: skip Draft PR and delete temporary worktree & branch
            if not changes_proposed or not changed_entries:
                return ReflectRecord(
                    status="completed",
                    changes_proposed=False,
                    commit_sha=None,
                    files_changed=[],
                    draft_pr_ref=None,
                    reflect_branch=None,
                    summary="no changes proposed",
                    conversation_id=conv_id,
                    duration_seconds=duration_seconds,
                    num_turns=num_turns,
                    usage=usage,
                    error=None,
                )

            # Concrete edits proposed: require non-empty commit_message
            if not isinstance(commit_message, str) or not commit_message.strip():
                return ReflectRecord(
                    status="warning",
                    changes_proposed=True,
                    summary=summary,
                    conversation_id=conv_id,
                    duration_seconds=duration_seconds,
                    num_turns=num_turns,
                    usage=usage,
                    error="Reflect returned changes_proposed=true with empty/null commit_message.",
                )

            # Host stages and commits concrete edits
            if self._is_aborted():
                return ReflectRecord(
                    status="warning",
                    conversation_id=conv_id,
                    duration_seconds=duration_seconds,
                    num_turns=num_turns,
                    usage=usage,
                    error=REASON_ABORTED_BY_USER,
                )
            commit_sha = self.workspace.stage_and_commit(reflect_wt, commit_message.strip())
            authoritative_files = self.workspace.get_diff_name_only(
                reflect_wt, f"{base_ref}..HEAD"
            )
            if not authoritative_files:
                return ReflectRecord(
                    status="completed",
                    changes_proposed=False,
                    commit_sha=None,
                    files_changed=[],
                    draft_pr_ref=None,
                    reflect_branch=None,
                    summary="no changes proposed",
                    conversation_id=conv_id,
                    duration_seconds=duration_seconds,
                    num_turns=num_turns,
                    usage=usage,
                    error=None,
                )

            if self._is_aborted():
                return ReflectRecord(
                    status="warning",
                    conversation_id=conv_id,
                    duration_seconds=duration_seconds,
                    num_turns=num_turns,
                    usage=usage,
                    error=REASON_ABORTED_BY_USER,
                )

            if self.provider.supports_remote_push:
                self.workspace.push_branch(reflect_wt, reflect_branch)
                pr_ref = self.provider.publish_reflect_pr(
                    ticket=ticket,
                    branch=reflect_branch,
                    base_branch=self.config.base_branch,
                    summary=summary,
                    files_changed=authoritative_files,
                )
                # GitHub: delete BOTH temporary reflect worktree AND local reflect branch
                delete_branch_in_cleanup = True
                return ReflectRecord(
                    status="completed",
                    changes_proposed=True,
                    commit_sha=commit_sha,
                    files_changed=authoritative_files,
                    draft_pr_ref=pr_ref,
                    reflect_branch=reflect_branch,
                    summary=summary,
                    conversation_id=conv_id,
                    duration_seconds=duration_seconds,
                    num_turns=num_turns,
                    usage=usage,
                    error=None,
                )

            # Local Markdown: record reflect_branch in state.json, preserve local branch,
            # and delete ONLY the temporary reflect worktree.
            self.provider.publish_reflect_pr(
                ticket=ticket,
                branch=reflect_branch,
                base_branch=self.config.base_branch,
                summary=summary,
                files_changed=authoritative_files,
            )
            delete_branch_in_cleanup = False
            return ReflectRecord(
                status="completed",
                changes_proposed=True,
                commit_sha=commit_sha,
                files_changed=authoritative_files,
                draft_pr_ref=None,
                reflect_branch=reflect_branch,
                summary=summary,
                conversation_id=conv_id,
                duration_seconds=duration_seconds,
                num_turns=num_turns,
                usage=usage,
                error=None,
            )

        except Exception as exc:
            err_msg = REASON_ABORTED_BY_USER if self._is_aborted() else str(exc)
            LOGGER.warning("Reflect failed non-fatally for %s: %s", ticket.ticket_id, err_msg)
            delete_branch_in_cleanup = True
            return ReflectRecord(
                status="warning",
                changes_proposed=False,
                commit_sha=None,
                files_changed=[],
                draft_pr_ref=None,
                reflect_branch=None,
                conversation_id=conv_id,
                duration_seconds=duration_seconds,
                num_turns=num_turns,
                usage=usage,
                error=err_msg,
            )
        finally:
            self._cleanup_artifacts(
                slug=ticket.slug,
                reflect_wt=reflect_wt,
                reflect_branch=reflect_branch,
                delete_branch=delete_branch_in_cleanup,
            )
