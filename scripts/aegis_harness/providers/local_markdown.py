"""Read-only Local Markdown BacklogProvider adapter.

Scans `<local_tickets_dir>/<feature-slug>/issues/<NN>-<slug>.md` strictly
read-only, never invokes `gh` or `git push`, reconciles merged branches via
`git merge-base --is-ancestor`, validates Spec path containment, and writes
runtime state exclusively to `.aegis/state.json`.
"""

from __future__ import annotations

from dataclasses import dataclass
import logging
import os
from pathlib import Path, PurePosixPath
import re
from typing import Any, Optional

from ..config import ConfigError, HarnessConfig
from ..models import REASON_ABORTED_BY_USER, ReadyTicket, utc_now_iso
from ..workspace import WorkspaceManager
from . import BacklogProvider

LOGGER = logging.getLogger(__name__)

TICKET_FILENAME_RE = re.compile(r"^(\d+)-(.+)\.md$")
FRONTMATTER_RE = re.compile(r"\A---\s*\n(.*?)\n---\s*\n?", re.DOTALL)
HEADING_RE = re.compile(r"^#\s+(.+)$", re.MULTILINE)

_METADATA_LINE_LABELS = re.compile(
    r"^\s*(?:\*\*|__)?labels(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.+?)\s*$",
    re.IGNORECASE | re.MULTILINE,
)
_METADATA_LINE_SPEC = re.compile(
    r"^\s*(?:\*\*|__)?spec(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.+?)\s*$",
    re.IGNORECASE | re.MULTILINE,
)
_METADATA_LINE_BLOCKED = re.compile(
    r"^\s*(?:\*\*|__)?blocked[\s_-]*by(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.+?)\s*$",
    re.IGNORECASE | re.MULTILINE,
)
_METADATA_LINE_STATUS = re.compile(
    r"^\s*(?:\*\*|__)?status(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.+?)\s*$",
    re.IGNORECASE | re.MULTILINE,
)

_MD_LINK_RE = re.compile(r"\[[^\]]*\]\(([^)]+)\)")
_NONE_BLOCKER_RE = re.compile(r"^(?:none|n/a|na|-|\u2014|null)(?:\b|\s*\()", re.IGNORECASE)
_DONE_STATUSES = frozenset({"done", "resolved", "closed"})
_ACTIVE_OR_DONE_STATE_STATUSES = frozenset(
    {"in_progress", "ready_for_human_merge", "completed", "escalated"}
)


def _sanitize_slug(raw: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]", "-", raw)


def _parse_frontmatter(text: str) -> tuple[dict[str, Any], str]:
    match = FRONTMATTER_RE.match(text)
    if not match:
        return {}, text
    fm_block = match.group(1)
    body = text[match.end() :]
    parsed: dict[str, Any] = {}
    current_list_key: Optional[str] = None
    for line in fm_block.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("- ") and current_list_key is not None:
            parsed.setdefault(current_list_key, []).append(stripped[2:].strip().strip("'\"`"))
            continue
        if ":" in stripped:
            key, val = stripped.split(":", 1)
            key_norm = key.strip().lower().replace("-", "_")
            val_clean = val.strip()
            if not val_clean:
                parsed[key_norm] = []
                current_list_key = key_norm
            else:
                parsed[key_norm] = val_clean
                current_list_key = None
    return parsed, body


def _parse_label_tokens(raw: Any) -> set[str]:
    if isinstance(raw, list):
        tokens: set[str] = set()
        for item in raw:
            tokens.update(_parse_label_tokens(str(item)))
        return tokens
    if not isinstance(raw, str):
        return set()
    cleaned = raw.strip().strip("[]")
    if not cleaned:
        return set()
    result: set[str] = set()
    for part in re.split(r"[,;]+", cleaned):
        token = part.strip().strip("'\"`").strip()
        if token:
            result.add(token)
    return result


def _clean_spec_value(raw: str) -> str:
    val = raw.strip()
    link_match = _MD_LINK_RE.search(val)
    if link_match:
        val = link_match.group(1).strip()
    val = val.strip("`'\"<>").strip()
    # Strip trailing parenthetical annotations like "(approved)" if separated by space
    if " " in val:
        val = val.split()[0].strip("`'\"<>,;)")
    return val


@dataclass(frozen=True)
class _ParsedLocalTicket:
    ticket_id: str
    feature_slug: str
    number_str: str
    number_int: int
    file_stem: str
    slug: str
    rel_path: str
    title: str
    body: str
    labels: set[str]
    explicit_spec: Optional[str]
    blocked_by_raw: Optional[str]
    md_status: Optional[str]


class LocalMarkdownProvider(BacklogProvider):
    """Strictly read-only Local Markdown provider (works offline and with `origin`)."""

    def __init__(self, *, config: HarnessConfig, workspace: WorkspaceManager) -> None:
        self.config = config
        self.workspace = workspace

    @property
    def name(self) -> str:
        return "local_markdown"

    @property
    def supports_remote_push(self) -> bool:
        return False

    def preflight(self) -> None:
        # Verify we are inside a valid git repository; NEVER invoke `gh` or `git push`.
        res = self.workspace.run_git(["rev-parse", "--git-dir"], check=False)
        if res.returncode != 0:
            raise ConfigError(f"{self.workspace.repo_root} is not a valid git repository.")

    def _reconcile_completed_merges(self, base_ref: str) -> dict[str, Any]:
        """Auto-transition `ready_for_human_merge` entries whose `head_sha` is an ancestor of `base_ref`."""
        state = self.workspace.read_state()
        candidates: list[tuple[str, str]] = []
        for tid, entry in (state.get("tickets") or {}).items():
            if not isinstance(entry, dict):
                continue
            if entry.get("status") == "ready_for_human_merge" and entry.get("head_sha"):
                candidates.append((tid, str(entry["head_sha"])))

        merged_ids: list[str] = []
        for tid, head_sha in candidates:
            if self.workspace.is_ancestor(head_sha, base_ref):
                merged_ids.append(tid)

        if merged_ids:
            now = utc_now_iso()

            def _mark_completed(cur: dict[str, Any]) -> None:
                tickets = cur.setdefault("tickets", {})
                for tid in merged_ids:
                    entry = tickets.get(tid)
                    if isinstance(entry, dict) and entry.get("status") == "ready_for_human_merge":
                        entry["status"] = "completed"
                        entry["completed_at"] = now
                        entry["updated_at"] = now

            self.workspace.update_state(_mark_completed)
            state = self.workspace.read_state()
        return state

    def _discover_all_tickets(self) -> list[_ParsedLocalTicket]:
        base_dir = self.workspace.repo_root / self.config.local_tickets_dir
        if not base_dir.is_dir():
            return []

        discovered: list[_ParsedLocalTicket] = []
        for feature_dir in sorted(p for p in base_dir.iterdir() if p.is_dir()):
            issues_dir = feature_dir / "issues"
            if not issues_dir.is_dir():
                continue
            feature_slug = feature_dir.name
            for md_file in sorted(p for p in issues_dir.iterdir() if p.is_file()):
                match = TICKET_FILENAME_RE.match(md_file.name)
                if not match:
                    continue
                number_str = match.group(1)
                file_stem = md_file.stem
                ticket_id = f"{feature_slug}/{file_stem}"
                slug = _sanitize_slug(f"{feature_slug}--{file_stem}")
                rel_path = md_file.relative_to(self.workspace.repo_root).as_posix()
                try:
                    raw_text = md_file.read_text(encoding="utf-8")
                except OSError as exc:
                    LOGGER.warning("Skipping unreadable ticket %s: %s", rel_path, exc)
                    continue
                parsed = self._parse_ticket_markdown(
                    raw_text=raw_text,
                    ticket_id=ticket_id,
                    feature_slug=feature_slug,
                    number_str=number_str,
                    file_stem=file_stem,
                    slug=slug,
                    rel_path=rel_path,
                )
                discovered.append(parsed)

        discovered.sort(key=lambda t: t.rel_path)
        return discovered

    @staticmethod
    def _parse_ticket_markdown(
        *,
        raw_text: str,
        ticket_id: str,
        feature_slug: str,
        number_str: str,
        file_stem: str,
        slug: str,
        rel_path: str,
    ) -> _ParsedLocalTicket:
        fm, body = _parse_frontmatter(raw_text)

        heading = HEADING_RE.search(body)
        title = heading.group(1).strip() if heading else file_stem

        labels: set[str] = set()
        if "labels" in fm:
            labels.update(_parse_label_tokens(fm["labels"]))
        for m in _METADATA_LINE_LABELS.finditer(body):
            labels.update(_parse_label_tokens(m.group(1)))

        explicit_spec: Optional[str] = None
        if isinstance(fm.get("spec"), str) and fm["spec"].strip():
            explicit_spec = _clean_spec_value(fm["spec"])
        else:
            spec_m = _METADATA_LINE_SPEC.search(body)
            if spec_m:
                explicit_spec = _clean_spec_value(spec_m.group(1))

        blocked_by_raw: Optional[str] = None
        if "blocked_by" in fm:
            raw_b = fm["blocked_by"]
            if isinstance(raw_b, list):
                blocked_by_raw = ", ".join(str(x) for x in raw_b)
            elif isinstance(raw_b, str):
                blocked_by_raw = raw_b.strip()
        else:
            blk_m = _METADATA_LINE_BLOCKED.search(body)
            if blk_m:
                blocked_by_raw = blk_m.group(1).strip()

        md_status: Optional[str] = None
        if isinstance(fm.get("status"), str) and fm["status"].strip():
            md_status = fm["status"].strip().lower()
        else:
            st_m = _METADATA_LINE_STATUS.search(body)
            if st_m:
                md_status = st_m.group(1).strip().strip("`'\"*").lower()

        return _ParsedLocalTicket(
            ticket_id=ticket_id,
            feature_slug=feature_slug,
            number_str=number_str,
            number_int=int(number_str),
            file_stem=file_stem,
            slug=slug,
            rel_path=rel_path,
            title=title,
            body=body.strip(),
            labels=labels,
            explicit_spec=explicit_spec,
            blocked_by_raw=blocked_by_raw,
            md_status=md_status,
        )

    def _resolve_and_validate_spec(
        self,
        ticket: _ParsedLocalTicket,
        base_ref: str,
    ) -> Optional[tuple[str, bool]]:
        """Validate Spec path containment inside repo root and existence.

        Returns `(repo_relative_posix_spec_path, spec_is_untracked)` or `None` if invalid/missing.
        """
        if ticket.explicit_spec:
            raw_spec = ticket.explicit_spec
        else:
            raw_spec = f"{self.config.local_tickets_dir}/{ticket.feature_slug}/spec.md"

        if not raw_spec or "\\" in raw_spec or os.path.isabs(raw_spec) or Path(raw_spec).is_absolute():
            LOGGER.warning("Ticket %s has invalid absolute/non-POSIX Spec path: %r", ticket.ticket_id, raw_spec)
            return None

        pure = PurePosixPath(raw_spec)
        parts = pure.parts
        if not parts or ".." in parts or "." in parts or ".git" in parts:
            LOGGER.warning("Ticket %s Spec path attempts traversal or invalid component: %r", ticket.ticket_id, raw_spec)
            return None

        norm_posix = pure.as_posix()
        check_path = self.workspace.repo_root
        for part in parts:
            check_path = check_path / part
            if os.path.islink(check_path):
                LOGGER.warning("Ticket %s Spec path traverses symlink: %r", ticket.ticket_id, raw_spec)
                return None

        repo_real = os.path.realpath(self.workspace.repo_root)
        candidate = self.workspace.repo_root / norm_posix
        candidate_real = os.path.realpath(candidate)

        try:
            common = os.path.commonpath([repo_real, candidate_real])
        except ValueError:
            return None
        if common != repo_real or candidate_real == repo_real:
            LOGGER.warning(
                "Ticket %s Spec path resolves outside repository root: %r -> %s",
                ticket.ticket_id,
                raw_spec,
                candidate_real,
            )
            return None

        norm_rel = Path(candidate_real).relative_to(Path(repo_real)).as_posix()
        if ".git" in PurePosixPath(norm_rel).parts:
            LOGGER.warning("Ticket %s Spec path targets .git/: %r", ticket.ticket_id, raw_spec)
            return None
        # Also verify the declared relative path itself (e.g. symlink inside repo pointing outside was already caught above)
        exists_in_base = self.workspace.file_exists_at_ref(base_ref, norm_rel)
        exists_on_disk = candidate.is_file() and not os.path.islink(candidate)

        if not exists_on_disk and not exists_in_base:
            LOGGER.warning("Ticket %s linked Spec does not exist: %s", ticket.ticket_id, raw_spec)
            return None

        spec_is_untracked = exists_on_disk and not exists_in_base
        return norm_rel, spec_is_untracked

    def _dependencies_satisfied(
        self,
        ticket: _ParsedLocalTicket,
        all_tickets: list[_ParsedLocalTicket],
        state: dict[str, Any],
    ) -> bool:
        raw = ticket.blocked_by_raw
        if raw is None or not raw.strip():
            return True
        stripped = raw.strip().strip("`'\"*").strip()
        if not stripped or _NONE_BLOCKER_RE.match(stripped):
            return True

        # Build lookup indices
        by_id = {t.ticket_id: t for t in all_tickets}
        same_feature = [t for t in all_tickets if t.feature_slug == ticket.feature_slug]
        by_stem_same = {t.file_stem: t for t in same_feature}
        by_num_same: dict[int, list[_ParsedLocalTicket]] = {}
        for t in same_feature:
            by_num_same.setdefault(t.number_int, []).append(t)

        # Extract blocker tokens separated by comma/semicolon/"and"
        raw_parts = re.split(r"[,;]+|\band\b", stripped, flags=re.IGNORECASE)
        tokens: list[str] = []
        for part in raw_parts:
            part_clean = part.strip().strip("`'\"()[]")
            if not part_clean:
                continue
            # Handle prefixes like "Ticket #01", "Issue 02", "#01", "01-core.md", "feat/01-core"
            part_clean = re.sub(r"^(?:ticket|issue)\s+", "", part_clean, flags=re.IGNORECASE).strip()
            part_clean = part_clean.lstrip("#").strip()
            if part_clean.endswith(".md"):
                part_clean = part_clean[:-3]
            if part_clean:
                tokens.append(part_clean)

        if not tokens:
            LOGGER.warning("Ticket %s has unparseable Blocked by line %r; failing closed.", ticket.ticket_id, raw)
            return False

        tickets_state = state.get("tickets") or {}
        for token in tokens:
            resolved: Optional[_ParsedLocalTicket] = None
            if "/" in token:
                resolved = by_id.get(token)
            elif token in by_stem_same:
                resolved = by_stem_same[token]
            elif token.isdigit():
                matches = by_num_same.get(int(token), [])
                if len(matches) == 1:
                    resolved = matches[0]
            else:
                # Fallback: check prefix like `01-...`
                num_match = re.match(r"^(\d+)(?:-.+)?$", token)
                if num_match:
                    matches = by_num_same.get(int(num_match.group(1)), [])
                    if len(matches) == 1 and (token == matches[0].file_stem or token == num_match.group(1)):
                        resolved = matches[0]

            if resolved is None:
                LOGGER.warning(
                    "Ticket %s references nonexistent blocker %r; failing closed.",
                    ticket.ticket_id,
                    token,
                )
                return False

            st_entry = tickets_state.get(resolved.ticket_id)
            state_completed = isinstance(st_entry, dict) and st_entry.get("status") == "completed"
            md_completed = resolved.md_status in _DONE_STATUSES
            if not (state_completed or md_completed):
                return False

        return True

    def list_ready_tickets(
        self,
        base_ref: str,
        ticket_id: Optional[str] = None,
    ) -> list[ReadyTicket]:
        state = self._reconcile_completed_merges(base_ref)
        all_tickets = self._discover_all_tickets()
        tickets_state = state.get("tickets") or {}

        normalized_filter: Optional[str] = None
        if ticket_id is not None:
            normalized_filter = ticket_id.strip()
            if normalized_filter.endswith(".md"):
                normalized_filter = normalized_filter[:-3]

        ready: list[ReadyTicket] = []
        for parsed in all_tickets:
            if normalized_filter is not None and parsed.ticket_id != normalized_filter:
                continue

            # 1. Must carry configured labels.ready and not be done in markdown
            if self.config.labels.ready not in parsed.labels:
                continue
            if parsed.md_status in _DONE_STATUSES:
                continue

            # 2. Must not be in_progress, ready_for_human_merge, or completed in state.json.
            #    Escalated / force-stopped tickets are skipped in unattended waves (ticket_id is None),
            #    but allowed to re-enter when explicitly targeted via `--ticket <id>`.
            st_entry = tickets_state.get(parsed.ticket_id)
            reentry_mode = "fresh"
            if isinstance(st_entry, dict):
                st_status = st_entry.get("status")
                if st_status == "escalated" and normalized_filter is not None:
                    if st_entry.get("escalation_reason") == REASON_ABORTED_BY_USER:
                        reentry_mode = "resume"
                    else:
                        reentry_mode = "escalated"
                elif st_status in _ACTIVE_OR_DONE_STATE_STATUSES:
                    continue
            if reentry_mode == "fresh":
                if self.config.labels.resume in parsed.labels:
                    reentry_mode = "resume"
                elif self.config.labels.escalated in parsed.labels:
                    reentry_mode = "escalated"

            # 3. No live-PID lockfile at .aegis/locks/<slug>.lock
            if self.workspace.has_live_lock(parsed.slug):
                continue

            # 4. Validated Spec containment & existence
            spec_res = self._resolve_and_validate_spec(parsed, base_ref)
            if spec_res is None:
                continue
            spec_path, spec_is_untracked = spec_res

            # 5. All blocked-by dependencies satisfied
            if not self._dependencies_satisfied(parsed, all_tickets, state):
                continue

            ready.append(
                ReadyTicket(
                    ticket_id=parsed.ticket_id,
                    slug=parsed.slug,
                    title=parsed.title,
                    body=parsed.body,
                    spec_path=spec_path,
                    branch=f"aegis/{parsed.slug}",
                    provider=self.name,
                    source_path=parsed.rel_path,
                    spec_is_untracked=spec_is_untracked,
                    reentry_mode=reentry_mode,
                )
            )

        return ready

    def claim_ticket(self, ticket: ReadyTicket) -> None:
        self.workspace.upsert_ticket_state(
            ticket.ticket_id,
            slug=ticket.slug,
            status="in_progress",
            branch=ticket.branch,
            escalation_reason=None,
        )

    def publish_draft_pr(
        self,
        ticket: ReadyTicket,
        branch: str,
        base_branch: str,
        attempt_summary: str,
    ) -> Optional[str]:
        return None

    def mark_ready_for_human(
        self,
        ticket: ReadyTicket,
        pr_ref: Optional[str],
        branch: str,
        head_sha: str,
        review_path: str,
        attempt: int,
        max_attempts: int,
        summary: str,
    ) -> None:
        self.workspace.upsert_ticket_state(
            ticket.ticket_id,
            slug=ticket.slug,
            status="ready_for_human_merge",
            branch=branch,
            head_sha=head_sha,
            pr_ref=None,
            worktree_path=None,
            escalation_reason=None,
        )

    def escalate_ticket(
        self,
        ticket: ReadyTicket,
        reason: str,
        run_record_path: Path,
        worktree_path: Optional[Path],
        pr_ref: Optional[str],
        latest_review_path: Optional[str],
    ) -> None:
        wt_rel: Optional[str] = None
        if worktree_path is not None:
            try:
                wt_rel = worktree_path.relative_to(self.workspace.repo_root).as_posix()
            except ValueError:
                wt_rel = str(worktree_path)
        self.workspace.upsert_ticket_state(
            ticket.ticket_id,
            slug=ticket.slug,
            status="escalated",
            branch=ticket.branch,
            worktree_path=wt_rel,
            escalation_reason=reason,
        )

    def publish_reflect_pr(
        self,
        ticket: ReadyTicket,
        branch: str,
        base_branch: str,
        summary: str,
        files_changed: list[str],
    ) -> Optional[str]:
        self.workspace.upsert_ticket_state(
            ticket.ticket_id,
            slug=ticket.slug,
            reflect_branch=branch,
        )
        return branch
