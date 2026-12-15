"""GitHub Issues BacklogProvider adapter.

Implements the narrow 6-operation BacklogProvider seam for repositories using
GitHub Issues + Pull Requests via the injected `CommandRunner` (`gh` CLI):
- Fail-fast preflight (non-empty `maintainers`, `origin` remote, `gh auth status`)
- Canonical numeric Ticket IDs (`"42"` / `"#42"` -> `ticket-42`, `aegis/ticket-42`)
- Paginated timeline maintainer allowlist (case-insensitive)
- Native `issue_dependencies_summary.blocked_by` + body `Blocked by: #N` gating
- Spec path containment & existence at `<base_ref>`
- Prompt-injection hygiene (issue comments never fetched or included)
- Host-owned Draft -> Ready PR lifecycle with dual label cleanup & Escalation handoff
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path, PurePosixPath
import re
from typing import Any, Optional
from urllib.parse import quote

from ..config import ConfigError, HarnessConfig
from ..models import CommandResult, REASON_ABORTED_BY_USER, REASON_WORKTREE_CONFLICT, ReadyTicket
from ..runner import CommandRunner
from ..workspace import HostCommandError, WorkspaceManager
from . import BacklogProvider

LOGGER = logging.getLogger(__name__)

_GITHUB_REMOTE_RE = re.compile(
    r"^(?:https?://[^/\s]+/|ssh://(?:[^@\s]+@)?[^/\s]+/|[^@:\s]+@[^:\s]+:)"
    r"([^/\s]+)/([^/\s]+?)(?:\.git)?/?$"
)
_SPEC_LINE_RE = re.compile(
    r"^\s*(?:[-*]\s+)?(?:\*\*|__)?spec(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.+?)\s*$",
    re.IGNORECASE | re.MULTILINE,
)
_SPEC_INLINE_RE = re.compile(
    r"(?:^|[\s(`])(?:\*\*|__)?spec(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*([^\s)`\"']+)",
    re.IGNORECASE,
)
_PART_OF_LINE_RE = re.compile(
    r"^\s*(?:[-*]\s+)?(?:\*\*|__)?part\s+of(?:\*\*|__)?\s*:?\s*(?:\*\*|__)?\s*(.+?)\s*$",
    re.IGNORECASE | re.MULTILINE,
)
_PARENT_SECTION_RE = re.compile(
    r"^##\s+Parent\s*$\s*^([^\n#]*?#\d+[^\n]*|https?://[^\s]+/issues/\d+[^\n]*)",
    re.IGNORECASE | re.MULTILINE,
)
_GITHUB_ISSUE_URL_RE = re.compile(
    r"^https?://[^/\s]+/([^/\s]+)/([^/\s]+)/issues/([1-9][0-9]*)(?:/|#.*|\?.*)?$",
    re.IGNORECASE,
)
_MD_LINK_RE = re.compile(r"\[[^\]]*\]\(([^)]+)\)")
_BLOCKED_BY_LINE_RE = re.compile(
    r"^\s*(?:[-*]\s+)?(?:\*\*|__)?blocked[\s_-]*by(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.+?)\s*$",
    re.IGNORECASE | re.MULTILINE,
)
_NONE_BLOCKER_RE = re.compile(r"^(?:none|n/a|na|-|\u2014|null)(?:\b|\s*\()", re.IGNORECASE)
_PAREN_NOTE_RE = re.compile(r"\([^)]*\)")
_ISSUE_REF_RE = re.compile(r"#(\d+)")


def parse_github_repo_slug(remote_url: str) -> str:
    """Extract `owner/repo` from a GitHub HTTPS/SSH remote URL, or fall back to `{owner}/{repo}`."""
    match = _GITHUB_REMOTE_RE.match(remote_url.strip())
    if not match:
        return "{owner}/{repo}"
    return f"{match.group(1)}/{match.group(2)}"


def _normalize_ticket_id(raw: str) -> Optional[str]:
    """Normalize `"42"` or `"#42"` to canonical `"42"`; return None if invalid."""
    cleaned = raw.strip()
    if cleaned.startswith("#"):
        cleaned = cleaned[1:].strip()
    if not re.fullmatch(r"[1-9][0-9]*", cleaned):
        return None
    return cleaned


def _parse_paginated_json_array(raw_stdout: str) -> list[Any]:
    """Decode a single JSON array or concatenated `gh api --paginate` JSON arrays."""
    text = raw_stdout.strip()
    if not text:
        return []
    decoder = json.JSONDecoder()
    idx = 0
    length = len(text)
    items: list[Any] = []
    while idx < length:
        while idx < length and text[idx].isspace():
            idx += 1
        if idx >= length:
            break
        obj, end_idx = decoder.raw_decode(text, idx)
        if isinstance(obj, list):
            items.extend(obj)
        else:
            raise ValueError(f"Expected JSON array page from gh api, got {type(obj).__name__}.")
        idx = end_idx
    return items


def _clean_spec_value(raw: str) -> str:
    val = raw.strip()
    link_match = _MD_LINK_RE.search(val)
    if link_match:
        val = link_match.group(1).strip()
    val = val.strip("`'\"<>").strip()
    if " " in val:
        val = val.split()[0].strip("`'\"<>,;)")
    return val


def _extract_spec_path(body: str) -> Optional[str]:
    line_match = _SPEC_LINE_RE.search(body)
    if line_match:
        cleaned = _clean_spec_value(line_match.group(1))
        if cleaned:
            return cleaned
    inline_match = _SPEC_INLINE_RE.search(body)
    if inline_match:
        cleaned = _clean_spec_value(inline_match.group(1))
        if cleaned:
            return cleaned
    part_of_match = _PART_OF_LINE_RE.search(body)
    if part_of_match:
        cleaned = _clean_spec_value(part_of_match.group(1))
        if cleaned:
            return cleaned
    parent_match = _PARENT_SECTION_RE.search(body)
    if parent_match:
        raw_parent = parent_match.group(1).strip()
        issue_ref = _ISSUE_REF_RE.search(raw_parent)
        if issue_ref:
            return f"#{issue_ref.group(1)}"
        cleaned = _clean_spec_value(raw_parent)
        if cleaned:
            return cleaned
    return None


def _parse_github_spec_issue_ref(raw_spec: str, repo_slug: str) -> Optional[int]:
    """Return issue number if `raw_spec` is `#N` or a same-repo GitHub issue URL, else None."""
    cleaned = raw_spec.strip().rstrip(".,;:")
    m_hash = re.fullmatch(r"#([1-9][0-9]*)", cleaned)
    if m_hash:
        return int(m_hash.group(1))
    m_url = _GITHUB_ISSUE_URL_RE.match(cleaned)
    if m_url:
        owner, repo, num_str = m_url.group(1), m_url.group(2), m_url.group(3)
        if repo_slug != "{owner}/{repo}" and f"{owner}/{repo}".lower() != repo_slug.lower():
            return None
        return int(num_str)
    return None


def _extract_issue_labels(issue: dict[str, Any]) -> set[str]:
    labels: set[str] = set()
    raw_labels = issue.get("labels")
    if not isinstance(raw_labels, list):
        return labels
    for entry in raw_labels:
        if isinstance(entry, dict):
            name = entry.get("name")
            if isinstance(name, str) and name.strip():
                labels.add(name.strip())
        elif isinstance(entry, str) and entry.strip():
            labels.add(entry.strip())
    return labels


class GitHubProvider(BacklogProvider):
    """GitHub Issues & Pull Requests BacklogProvider adapter."""

    def __init__(
        self,
        *,
        config: HarnessConfig,
        workspace: WorkspaceManager,
        command_runner: CommandRunner,
    ) -> None:
        self.config = config
        self.workspace = workspace
        self.command_runner = command_runner

    @property
    def name(self) -> str:
        return "github"

    @property
    def supports_remote_push(self) -> bool:
        return True

    def _run_gh(self, args: list[str], *, check: bool = True) -> CommandResult:
        cmd = ["gh", *args]
        res = self.command_runner.run(cmd, cwd=self.workspace.repo_root)
        if check and (res.timed_out or res.returncode != 0):
            detail = res.stderr.strip() or res.stdout.strip() or "command failed"
            if res.timed_out:
                detail = f"timed out ({detail})"
            raise HostCommandError(
                f"GitHub CLI command failed ({res.returncode}): {' '.join(cmd)}: {detail}",
                command=cmd,
                returncode=res.returncode,
                stderr=res.stderr,
            )
        return res

    def _resolve_repo_slug(self) -> str:
        res = self.workspace.run_git(["remote", "get-url", "origin"], check=False)
        if res.returncode != 0 or not res.stdout.strip():
            return "{owner}/{repo}"
        return parse_github_repo_slug(res.stdout.strip())

    def preflight(self) -> None:
        maintainers = [m.strip() for m in self.config.maintainers if isinstance(m, str) and m.strip()]
        if not maintainers:
            raise ConfigError(
                "Config field 'maintainers' MUST be a non-empty list when provider is 'github' (fail-closed)."
            )
        res_git = self.workspace.run_git(["rev-parse", "--git-dir"], check=False)
        if res_git.returncode != 0:
            raise ConfigError(f"{self.workspace.repo_root} is not a valid git repository.")
        if not self.workspace.has_remote("origin"):
            raise ConfigError(
                "Git remote 'origin' is required when provider is 'github'."
            )
        auth_res = self.command_runner.run(["gh", "auth", "status"], cwd=self.workspace.repo_root)
        if auth_res.timed_out or auth_res.returncode != 0:
            detail = auth_res.stderr.strip() or auth_res.stdout.strip() or "not authenticated"
            raise ConfigError(
                f"GitHub CLI authentication check failed (`gh auth status`): {detail}"
            )

    def _validate_spec_at_base_ref(
        self,
        issue_number: int,
        raw_spec: Optional[str],
        base_ref: str,
    ) -> Optional[str]:
        if not raw_spec:
            LOGGER.warning("GitHub issue #%s is missing a linked 'Spec:' path.", issue_number)
            return None
        if "\\" in raw_spec or os.path.isabs(raw_spec) or Path(raw_spec).is_absolute():
            LOGGER.warning("GitHub issue #%s has invalid non-relative Spec path: %r", issue_number, raw_spec)
            return None

        pure = PurePosixPath(raw_spec)
        if not pure.parts or ".." in pure.parts or "." in pure.parts or ".git" in pure.parts:
            LOGGER.warning("GitHub issue #%s Spec path attempts traversal or invalid component: %r", issue_number, raw_spec)
            return None

        norm_rel = pure.as_posix()

        # Check local realpath containment to block symlink escapes on disk
        repo_real = os.path.realpath(self.workspace.repo_root)
        candidate_path = self.workspace.repo_root / norm_rel
        # Reject any symlink component on disk
        check_path = self.workspace.repo_root
        for part in pure.parts:
            check_path = check_path / part
            if os.path.islink(check_path):
                LOGGER.warning("GitHub issue #%s Spec path traverses symlink: %r", issue_number, norm_rel)
                return None

        candidate_real = os.path.realpath(candidate_path)
        try:
            common = os.path.commonpath([repo_real, candidate_real])
        except ValueError:
            return None
        if common != repo_real or candidate_real == repo_real:
            LOGGER.warning("GitHub issue #%s Spec path escapes repo root: %r", issue_number, norm_rel)
            return None

        # Verify Spec exists as a regular file blob (not symlink 120000 or tree) at <base_ref>
        # Use -z + exact path equality to neutralize git pathspec magic (e.g. :(top), :(icase)).
        tree_res = self.workspace.run_git(["ls-tree", "-z", base_ref, "--", norm_rel], check=False)
        entries = [entry for entry in tree_res.stdout.split("\0") if entry]
        if tree_res.returncode != 0 or len(entries) != 1:
            LOGGER.warning(
                "GitHub issue #%s linked Spec %r does not exist at %s.",
                issue_number,
                norm_rel,
                base_ref,
            )
            return None
        meta, sep, tree_path = entries[0].partition("\t")
        parts = meta.split()
        if (
            not sep
            or tree_path != norm_rel
            or len(parts) < 3
            or parts[0] not in ("100644", "100755")
            or parts[1] != "blob"
        ):
            LOGGER.warning(
                "GitHub issue #%s linked Spec %r at %s is not a regular file (ls-tree: %s).",
                issue_number,
                norm_rel,
                base_ref,
                entries[0],
            )
            return None
        return norm_rel

    def _fetch_and_validate_spec_issue(
        self,
        repo_slug: str,
        ticket_issue_number: int,
        spec_issue_number: int,
        spec_issue_cache: dict[int, Optional[tuple[str, str]]],
    ) -> Optional[tuple[str, str]]:
        """Fetch a GitHub Spec Issue (title + body only, never comments) authored by a maintainer."""
        if spec_issue_number in spec_issue_cache:
            return spec_issue_cache[spec_issue_number]

        allowed = {m.strip().lower() for m in self.config.maintainers if m.strip()}
        if not allowed:
            spec_issue_cache[spec_issue_number] = None
            return None

        res = self._run_gh(["api", f"repos/{repo_slug}/issues/{spec_issue_number}"], check=False)
        if res.timed_out or res.returncode != 0:
            LOGGER.warning(
                "GitHub issue #%s linked Spec issue #%s could not be fetched; failing closed.",
                ticket_issue_number,
                spec_issue_number,
            )
            spec_issue_cache[spec_issue_number] = None
            return None

        try:
            data = json.loads(res.stdout)
        except json.JSONDecodeError as exc:
            LOGGER.warning(
                "GitHub issue #%s linked Spec issue #%s returned malformed JSON (%s); failing closed.",
                ticket_issue_number,
                spec_issue_number,
                exc,
            )
            spec_issue_cache[spec_issue_number] = None
            return None

        if not isinstance(data, dict) or "pull_request" in data:
            LOGGER.warning(
                "GitHub issue #%s linked Spec #%s is not an issue; failing closed.",
                ticket_issue_number,
                spec_issue_number,
            )
            spec_issue_cache[spec_issue_number] = None
            return None

        author = data.get("user")
        author_login = author.get("login") if isinstance(author, dict) else None
        if not isinstance(author_login, str) or author_login.strip().lower() not in allowed:
            LOGGER.warning(
                "GitHub issue #%s linked Spec issue #%s author %r is not in maintainers allowlist; failing closed.",
                ticket_issue_number,
                spec_issue_number,
                author_login,
            )
            spec_issue_cache[spec_issue_number] = None
            return None

        spec_body = str(data.get("body") or "").strip()
        if not spec_body:
            LOGGER.warning(
                "GitHub issue #%s linked Spec issue #%s has an empty body; failing closed.",
                ticket_issue_number,
                spec_issue_number,
            )
            spec_issue_cache[spec_issue_number] = None
            return None

        spec_title = str(data.get("title") or f"Spec #{spec_issue_number}").strip()
        staged_content = f"# {spec_title} (#{spec_issue_number})\n\n{spec_body}\n"
        result = (f"#{spec_issue_number}", staged_content)
        spec_issue_cache[spec_issue_number] = result
        return result

    def _resolve_spec(
        self,
        repo_slug: str,
        issue_number: int,
        raw_spec: Optional[str],
        base_ref: str,
        spec_issue_cache: dict[int, Optional[tuple[str, str]]],
    ) -> Optional[tuple[str, Optional[str]]]:
        """Resolve either a GitHub Spec Issue (`#N`) or a committed repo-relative file path."""
        if not raw_spec:
            LOGGER.warning("GitHub issue #%s is missing a linked 'Spec:' path or parent issue.", issue_number)
            return None
        spec_issue_num = _parse_github_spec_issue_ref(raw_spec, repo_slug)
        if spec_issue_num is not None:
            return self._fetch_and_validate_spec_issue(
                repo_slug,
                issue_number,
                spec_issue_num,
                spec_issue_cache,
            )
        norm_rel = self._validate_spec_at_base_ref(issue_number, raw_spec, base_ref)
        if norm_rel is None:
            return None
        return norm_rel, None

    def _fetch_candidate_issues(
        self,
        repo_slug: str,
        ticket_id: Optional[str],
    ) -> list[dict[str, Any]]:
        if ticket_id is not None:
            normalized = _normalize_ticket_id(ticket_id)
            if normalized is None:
                LOGGER.warning("Invalid GitHub ticket ID format: %r", ticket_id)
                return []
            res = self._run_gh(["api", f"repos/{repo_slug}/issues/{normalized}"], check=False)
            if res.timed_out or res.returncode != 0:
                LOGGER.warning("GitHub issue #%s not found or unreachable.", normalized)
                return []
            try:
                data = json.loads(res.stdout)
            except json.JSONDecodeError as exc:
                LOGGER.warning("Malformed JSON for GitHub issue #%s: %s", normalized, exc)
                return []
            return [data] if isinstance(data, dict) else []

        ready_encoded = quote(self.config.labels.ready, safe="")
        endpoint = f"repos/{repo_slug}/issues?state=open&labels={ready_encoded}&per_page=100"
        res = self._run_gh(["api", "--paginate", endpoint], check=True)
        try:
            items = _parse_paginated_json_array(res.stdout)
        except ValueError as exc:
            raise HostCommandError(f"Failed to parse GitHub issues response: {exc}") from exc
        return [item for item in items if isinstance(item, dict)]

    def _is_authorized_ready_labeler(self, repo_slug: str, issue_number: int) -> bool:
        """Verify most recent `labeled` event for `labels.ready` came from an allowed maintainer."""
        allowed = {m.strip().lower() for m in self.config.maintainers if m.strip()}
        if not allowed:
            return False

        endpoint = f"repos/{repo_slug}/issues/{issue_number}/timeline"
        res = self._run_gh(["api", "--paginate", endpoint], check=False)
        if res.timed_out or res.returncode != 0:
            LOGGER.warning(
                "Skipping GitHub issue #%s: failed to fetch timeline events (%s).",
                issue_number,
                res.stderr.strip() or f"exit {res.returncode}",
            )
            return False

        try:
            events = _parse_paginated_json_array(res.stdout)
        except ValueError as exc:
            LOGGER.warning(
                "Skipping GitHub issue #%s: malformed timeline JSON (%s).",
                issue_number,
                exc,
            )
            return False

        latest_event: Optional[dict[str, Any]] = None
        for ev in events:
            if not isinstance(ev, dict):
                continue
            if ev.get("event") != "labeled":
                continue
            label = ev.get("label")
            if isinstance(label, dict) and label.get("name") == self.config.labels.ready:
                latest_event = ev

        if latest_event is None:
            LOGGER.warning(
                "Skipping GitHub issue #%s: no '%s' labeled event found in timeline.",
                issue_number,
                self.config.labels.ready,
            )
            return False

        actor = latest_event.get("actor")
        login = actor.get("login") if isinstance(actor, dict) else None
        if not isinstance(login, str) or not login.strip():
            LOGGER.warning(
                "Skipping GitHub issue #%s: missing actor login on most recent '%s' label event.",
                issue_number,
                self.config.labels.ready,
            )
            return False

        if login.strip().lower() not in allowed:
            LOGGER.warning(
                "Skipping GitHub issue #%s: '%s' label was most recently applied by unauthorized actor %r.",
                issue_number,
                self.config.labels.ready,
                login,
            )
            return False

        return True

    def _is_issue_closed(
        self,
        repo_slug: str,
        blocker_number: int,
        cache: dict[int, Optional[bool]],
    ) -> bool:
        if blocker_number in cache:
            return cache[blocker_number] is True

        res = self._run_gh(["api", f"repos/{repo_slug}/issues/{blocker_number}"], check=False)
        if res.timed_out or res.returncode != 0:
            LOGGER.warning(
                "Failed to resolve blocker GitHub issue #%s; failing closed.",
                blocker_number,
            )
            cache[blocker_number] = False
            return False
        try:
            data = json.loads(res.stdout)
        except json.JSONDecodeError:
            LOGGER.warning(
                "Malformed JSON while resolving blocker GitHub issue #%s; failing closed.",
                blocker_number,
            )
            cache[blocker_number] = False
            return False
        if not isinstance(data, dict):
            cache[blocker_number] = False
            return False
        is_closed = str(data.get("state", "")).strip().lower() == "closed"
        cache[blocker_number] = is_closed
        return is_closed

    def _dependencies_satisfied(
        self,
        repo_slug: str,
        issue_number: int,
        issue: dict[str, Any],
        body: str,
        blocker_state_cache: dict[int, Optional[bool]],
    ) -> bool:
        # 1. Native GitHub issue dependencies (`issue_dependencies_summary.blocked_by == 0`)
        if "issue_dependencies_summary" in issue and issue["issue_dependencies_summary"] is not None:
            summary = issue["issue_dependencies_summary"]
            if not isinstance(summary, dict):
                LOGGER.warning(
                    "GitHub issue #%s has malformed issue_dependencies_summary; failing closed.",
                    issue_number,
                )
                return False
            blocked_by = summary.get("blocked_by")
            if not isinstance(blocked_by, int) or isinstance(blocked_by, bool):
                LOGGER.warning(
                    "GitHub issue #%s has non-integer issue_dependencies_summary.blocked_by; failing closed.",
                    issue_number,
                )
                return False
            if blocked_by > 0:
                return False

        # 2. Body `Blocked by:` / `**Blocked by:**` references (`#<number>`)
        blocker_numbers: list[int] = []
        for match in _BLOCKED_BY_LINE_RE.finditer(body):
            raw_val = match.group(1).strip().strip("`'\"*").strip()
            if not raw_val or _NONE_BLOCKER_RE.match(raw_val):
                continue
            without_notes = _PAREN_NOTE_RE.sub("", raw_val)
            segments = re.split(r"[,;]+|\band\b", without_notes, flags=re.IGNORECASE)
            found_any = False
            for seg in segments:
                seg_clean = seg.strip()
                if not seg_clean:
                    continue
                refs = _ISSUE_REF_RE.findall(seg_clean)
                if not refs:
                    LOGGER.warning(
                        "GitHub issue #%s has unresolvable Blocked by segment %r; failing closed.",
                        issue_number,
                        seg_clean,
                    )
                    return False
                for ref in refs:
                    num = int(ref)
                    if num <= 0:
                        LOGGER.warning(
                            "GitHub issue #%s references invalid blocker #%s; failing closed.",
                            issue_number,
                            ref,
                        )
                        return False
                    blocker_numbers.append(num)
                    found_any = True
            if not found_any:
                LOGGER.warning(
                    "GitHub issue #%s has unparseable Blocked by line %r; failing closed.",
                    issue_number,
                    raw_val,
                )
                return False

        for blocker_num in blocker_numbers:
            if not self._is_issue_closed(repo_slug, blocker_num, blocker_state_cache):
                return False

        return True

    def list_ready_tickets(
        self,
        base_ref: str,
        ticket_id: Optional[str] = None,
    ) -> list[ReadyTicket]:
        repo_slug = self._resolve_repo_slug()
        candidates = self._fetch_candidate_issues(repo_slug, ticket_id)

        # Sort deterministically in ascending numeric issue order
        valid_candidates: list[tuple[int, dict[str, Any]]] = []
        for issue in candidates:
            if "pull_request" in issue:
                continue
            num = issue.get("number")
            if not isinstance(num, int) or isinstance(num, bool) or num <= 0:
                continue
            valid_candidates.append((num, issue))
        valid_candidates.sort(key=lambda pair: pair[0])

        blocker_state_cache: dict[int, Optional[bool]] = {}
        spec_issue_cache: dict[int, Optional[tuple[str, str]]] = {}
        ready: list[ReadyTicket] = []
        for number, issue in valid_candidates:
            if str(issue.get("state", "")).lower() != "open":
                continue

            labels = _extract_issue_labels(issue)
            if self.config.labels.ready not in labels:
                continue
            if self.config.labels.in_progress in labels:
                continue

            has_resume = self.config.labels.resume in labels
            has_escalated = self.config.labels.escalated in labels
            if self.config.labels.human in labels and not (has_escalated or has_resume):
                continue

            if has_resume:
                reentry_mode = "resume"
            elif has_escalated:
                reentry_mode = "escalated"
            else:
                reentry_mode = "fresh"

            slug = f"ticket-{number}"
            if self.workspace.has_live_lock(slug):
                continue

            body = str(issue.get("body") or "")
            raw_spec = _extract_spec_path(body)
            resolved_spec = self._resolve_spec(
                repo_slug,
                number,
                raw_spec,
                base_ref,
                spec_issue_cache,
            )
            if resolved_spec is None:
                continue
            spec_path, spec_content = resolved_spec

            if not self._dependencies_satisfied(
                repo_slug,
                number,
                issue,
                body,
                blocker_state_cache,
            ):
                continue

            if not self._is_authorized_ready_labeler(repo_slug, number):
                continue

            title = str(issue.get("title") or f"Issue #{number}").strip()
            ready.append(
                ReadyTicket(
                    ticket_id=str(number),
                    slug=slug,
                    title=title,
                    body=body.strip(),
                    spec_path=spec_path,
                    branch=f"aegis/{slug}",
                    provider=self.name,
                    source_path=None,
                    spec_is_untracked=spec_content is not None,
                    spec_content=spec_content,
                    reentry_mode=reentry_mode,
                    metadata={"issue_number": number, "labels": sorted(labels)},
                )
            )

        return ready

    def _relative_display_path(self, path: Optional[Path]) -> Optional[str]:
        if path is None:
            return None
        try:
            return path.relative_to(self.workspace.repo_root).as_posix()
        except ValueError:
            return str(path)

    @staticmethod
    def _extract_pr_ref_from_stdout(stdout: str, fallback: str) -> str:
        lines = [line.strip() for line in stdout.splitlines() if line.strip()]
        return lines[-1] if lines else fallback

    def claim_ticket(self, ticket: ReadyTicket) -> None:
        edit_args = [
            "issue",
            "edit",
            ticket.ticket_id,
            "--add-label",
            self.config.labels.in_progress,
        ]
        existing_labels = set(ticket.metadata.get("labels") or [])
        for stale_label in (
            self.config.labels.escalated,
            self.config.labels.resume,
            self.config.labels.human,
        ):
            if stale_label in existing_labels:
                edit_args.extend(["--remove-label", stale_label])
        self._run_gh(edit_args, check=True)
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
        list_res = self._run_gh(
            [
                "pr",
                "list",
                "--head",
                branch,
                "--base",
                base_branch,
                "--state",
                "open",
                "--json",
                "number,url",
            ],
            check=True,
        )
        try:
            existing = json.loads(list_res.stdout or "[]")
        except json.JSONDecodeError as exc:
            raise HostCommandError(f"Malformed JSON from `gh pr list`: {exc}") from exc

        if isinstance(existing, list) and existing:
            first = existing[0]
            if isinstance(first, dict):
                pr_ref = str(first.get("url") or first.get("number") or branch).strip()
                self.workspace.upsert_ticket_state(
                    ticket.ticket_id,
                    slug=ticket.slug,
                    pr_ref=pr_ref,
                )
                return pr_ref

        pr_title = (
            ticket.title
            if f"#{ticket.ticket_id}" in ticket.title
            else f"{ticket.title} (#{ticket.ticket_id})"
        )
        pr_body = "\n".join(
            [
                f"Closes #{ticket.ticket_id}",
                f"Spec: {ticket.spec_path}",
                "",
                "## Automated Execute Summary",
                attempt_summary.strip() or "(no summary provided)",
            ]
        )
        create_res = self._run_gh(
            [
                "pr",
                "create",
                "--draft",
                "--base",
                base_branch,
                "--head",
                branch,
                f"--title={pr_title}",
                f"--body={pr_body}",
            ],
            check=True,
        )
        pr_ref = self._extract_pr_ref_from_stdout(create_res.stdout, fallback=branch)
        self.workspace.upsert_ticket_state(
            ticket.ticket_id,
            slug=ticket.slug,
            pr_ref=pr_ref,
        )
        return pr_ref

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
        self._run_gh(
            [
                "issue",
                "edit",
                ticket.ticket_id,
                "--remove-label",
                self.config.labels.in_progress,
                "--remove-label",
                self.config.labels.ready,
            ],
            check=True,
        )
        target_pr = pr_ref or branch
        self._run_gh(["pr", "ready", target_pr], check=True)

        comment_body = "\n".join(
            [
                f"AEGIS Quality approved on attempt {attempt}/{max_attempts}.",
                "",
                f"- Review report: `{review_path}`",
                f"- Head commit: `{head_sha}`",
                f"- Summary: {summary.strip() or '(approved)'}",
                "",
                "Ready for human review and merge (never auto-merged).",
            ]
        )
        self._run_gh(["pr", "comment", target_pr, "--body", comment_body], check=True)

        self.workspace.upsert_ticket_state(
            ticket.ticket_id,
            slug=ticket.slug,
            status="ready_for_human_merge",
            branch=branch,
            head_sha=head_sha,
            pr_ref=pr_ref,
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
        wt_rel = self._relative_display_path(worktree_path)
        run_record_rel = self._relative_display_path(run_record_path) or str(run_record_path)

        self.workspace.upsert_ticket_state(
            ticket.ticket_id,
            slug=ticket.slug,
            status="escalated",
            branch=ticket.branch,
            pr_ref=pr_ref,
            worktree_path=wt_rel,
            escalation_reason=reason,
        )

        errors: list[str] = []

        if reason == REASON_ABORTED_BY_USER:
            edit_args = [
                "issue",
                "edit",
                ticket.ticket_id,
                "--remove-label",
                self.config.labels.in_progress,
                "--remove-label",
                self.config.labels.ready,
                "--add-label",
                self.config.labels.resume,
            ]
        else:
            edit_args = [
                "issue",
                "edit",
                ticket.ticket_id,
                "--remove-label",
                self.config.labels.in_progress,
                "--remove-label",
                self.config.labels.ready,
                "--add-label",
                self.config.labels.human,
                "--add-label",
                self.config.labels.escalated,
            ]

        edit_res = self._run_gh(edit_args, check=False)
        if edit_res.timed_out or edit_res.returncode != 0:
            detail = edit_res.stderr.strip() or edit_res.stdout.strip() or f"exit {edit_res.returncode}"
            errors.append(f"gh issue edit failed: {detail}")

        conflict_detail: Optional[str] = None
        if reason == REASON_WORKTREE_CONFLICT and run_record_path.is_file():
            try:
                rec_data = json.loads(run_record_path.read_text(encoding="utf-8"))
                host_errors = rec_data.get("host_errors") if isinstance(rec_data, dict) else None
                if isinstance(host_errors, list) and host_errors:
                    conflict_detail = str(host_errors[-1])
            except (OSError, json.JSONDecodeError):
                conflict_detail = None

        if reason == REASON_ABORTED_BY_USER:
            handoff_lines = [
                f"AEGIS Automation Harness paused issue #{ticket.ticket_id} after force stop (`{reason}`).",
                "",
                f"- Label applied: `{self.config.labels.resume}` (unfinished work preserved)",
                f"- Draft PR: {pr_ref if pr_ref else 'none'}",
                f"- Preserved worktree: `{wt_rel}`" if wt_rel else "- Preserved worktree: none",
                f"- Run Record: `{run_record_rel}`",
                f"- To resume: add `{self.config.labels.ready}` or run `aegis-harness run --ticket {ticket.ticket_id}`.",
            ]
        else:
            handoff_lines = [
                f"AEGIS Automation Harness escalated issue #{ticket.ticket_id} for human handoff.",
                "",
                f"- Escalation reason: `{reason}`",
                f"- Draft PR: {pr_ref if pr_ref else 'none'}",
                f"- Latest review report: `{latest_review_path}`" if latest_review_path else "- Latest review report: none",
                f"- Preserved worktree: `{wt_rel}`" if wt_rel else "- Preserved worktree: none",
                f"- Run Record: `{run_record_rel}`",
            ]
            if conflict_detail:
                handoff_lines.append(f"- Worktree inspection: {conflict_detail}")
                handoff_lines.append(
                    f"- To clean the existing worktree/branch and restart fresh: "
                    f"`aegis-harness run --ticket {ticket.ticket_id} --clean-worktree`"
                )
        comment_res = self._run_gh(
            [
                "issue",
                "comment",
                ticket.ticket_id,
                "--body",
                "\n".join(handoff_lines),
            ],
            check=False,
        )
        if comment_res.timed_out or comment_res.returncode != 0:
            detail = comment_res.stderr.strip() or comment_res.stdout.strip() or f"exit {comment_res.returncode}"
            errors.append(f"gh issue comment failed: {detail}")

        if errors:
            raise HostCommandError("; ".join(errors))

    def publish_reflect_pr(
        self,
        ticket: ReadyTicket,
        branch: str,
        base_branch: str,
        summary: str,
        files_changed: list[str],
    ) -> Optional[str]:
        pr_title = f"chore(reflect): learnings from {ticket.ticket_id}"
        file_lines = [f"- `{path}`" for path in files_changed] if files_changed else ["- (none)"]
        pr_body = "\n".join(
            [
                f"Automated post-cycle Reflect learnings from issue #{ticket.ticket_id}.",
                "",
                "## Summary",
                summary.strip() or "(no summary provided)",
                "",
                "## Files Changed",
                *file_lines,
                "",
                "Human review and merge required (never auto-merged).",
            ]
        )
        create_res = self._run_gh(
            [
                "pr",
                "create",
                "--draft",
                "--base",
                base_branch,
                "--head",
                branch,
                f"--title={pr_title}",
                f"--body={pr_body}",
            ],
            check=True,
        )
        pr_ref = self._extract_pr_ref_from_stdout(create_res.stdout, fallback=branch)
        self.workspace.upsert_ticket_state(
            ticket.ticket_id,
            slug=ticket.slug,
            reflect_branch=branch,
        )
        return pr_ref
