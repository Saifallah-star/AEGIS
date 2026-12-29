#!/usr/bin/env python3
"""Aegis PR Review Bot (stdlib-only).

Reviews GitHub pull requests using the Google Gemini API Free Tier and posts
a structured summary plus validated inline review comments with optional
one-click GitHub code suggestions.
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

GITHUB_API_BASE = "https://api.github.com"
GITHUB_API_VERSION = "2022-11-28"
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"

HUNK_HEADER_RE = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@")
REVIEW_COMMAND_RE = re.compile(r"^\s*/aegis\s+review\s*$", re.IGNORECASE | re.MULTILINE)

SKIP_BASENAMES = frozenset(
    {
        "package-lock.json",
        "yarn.lock",
        "pnpm-lock.yaml",
        "Cargo.lock",
        "poetry.lock",
    }
)

SKIP_SUFFIXES = (
    ".min.js",
    ".min.css",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".ico",
    ".pdf",
    ".woff2",
)

SKIP_PREFIXES = ("website/dist/",)
SKIP_EXACT_PATHS = frozenset({"website/src/data/catalog.json"})

SEVERITY_BADGES = {
    "critical": "🔴 **Critical**",
    "warning": "🟡 **Warning**",
    "suggestion": "💡 **Suggestion**",
}

REVIEW_RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "summary": {"type": "STRING"},
        "verdict": {
            "type": "STRING",
            "enum": ["APPROVE", "COMMENT", "REQUEST_CHANGES"],
        },
        "comments": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "path": {"type": "STRING"},
                    "line": {"type": "INTEGER"},
                    "start_line": {"type": "INTEGER"},
                    "severity": {
                        "type": "STRING",
                        "enum": ["critical", "warning", "suggestion"],
                    },
                    "title": {"type": "STRING"},
                    "body": {"type": "STRING"},
                    "suggestion": {"type": "STRING"},
                },
                "required": ["path", "line", "severity", "title", "body"],
            },
        },
    },
    "required": ["summary", "verdict", "comments"],
}


def is_review_command(body: str) -> bool:
    """Return True when a PR comment invokes `/aegis review` on its own line."""
    if not body:
        return False
    return REVIEW_COMMAND_RE.search(body) is not None


def parse_diff_valid_lines(patch: str) -> set[int]:
    """Return the set of valid RIGHT-side line numbers present in a unified diff patch."""
    valid_lines: set[int] = set()
    if not patch:
        return valid_lines

    new_line: int | None = None
    for raw_line in patch.splitlines():
        match = HUNK_HEADER_RE.match(raw_line)
        if match:
            new_line = int(match.group(1))
            continue
        if new_line is None:
            continue
        if raw_line.startswith("\\"):
            continue
        if raw_line.startswith("+") or raw_line.startswith(" "):
            valid_lines.add(new_line)
            new_line += 1
        elif raw_line.startswith("-"):
            continue
    return valid_lines


def should_skip_file(filename: str) -> bool:
    """Return True for lockfiles, minified bundles, binary/image assets, and generated artifacts."""
    normalized = filename.replace("\\", "/").lstrip("./")
    basename = normalized.rsplit("/", 1)[-1]
    lower = normalized.lower()

    if basename in SKIP_BASENAMES:
        return True
    if normalized in SKIP_EXACT_PATHS:
        return True
    if any(normalized.startswith(prefix) for prefix in SKIP_PREFIXES):
        return True
    if any(lower.endswith(suffix) for suffix in SKIP_SUFFIXES):
        return True
    return False


def _annotate_patch(patch: str) -> tuple[str, set[int]]:
    """Annotate a unified diff patch with explicit RIGHT-side line numbers (`L42:`)."""
    annotated: list[str] = []
    valid_lines: set[int] = set()
    new_line: int | None = None

    for raw_line in patch.splitlines():
        match = HUNK_HEADER_RE.match(raw_line)
        if match:
            new_line = int(match.group(1))
            annotated.append(raw_line)
            continue
        if new_line is None:
            annotated.append(raw_line)
            continue
        if raw_line.startswith("\\"):
            annotated.append(raw_line)
            continue
        if raw_line.startswith("+") or raw_line.startswith(" "):
            annotated.append(f"L{new_line}: {raw_line}")
            valid_lines.add(new_line)
            new_line += 1
        elif raw_line.startswith("-"):
            annotated.append(f"    {raw_line}")
        else:
            annotated.append(raw_line)

    return "\n".join(annotated), valid_lines


def build_numbered_diff(
    files: list[dict[str, Any]], max_chars: int = 60000
) -> tuple[str, dict[str, set[int]], list[str]]:
    """Build a line-numbered diff string, valid RIGHT-side line map, and skipped file list."""
    chunks: list[str] = []
    valid_lines_by_file: dict[str, set[int]] = {}
    skipped_files: list[str] = []
    total_chars = 0
    truncated = False

    for file_info in files:
        filename = str(file_info.get("filename") or "")
        if not filename:
            continue
        if truncated:
            skipped_files.append(filename)
            continue
        patch = file_info.get("patch")
        if should_skip_file(filename) or not isinstance(patch, str) or not patch.strip():
            skipped_files.append(filename)
            continue

        status = str(file_info.get("status") or "modified")
        annotated_patch, valid_lines = _annotate_patch(patch)
        chunk = f"=== File: {filename} ({status}) ===\n{annotated_patch}\n"

        if total_chars + len(chunk) > max_chars:
            truncated = True
            skipped_files.append(filename)
            continue

        chunks.append(chunk)
        valid_lines_by_file[filename] = valid_lines
        total_chars += len(chunk)

    return "\n".join(chunks), valid_lines_by_file, skipped_files


def build_review_prompt(
    pr_meta: dict[str, Any], numbered_diff: str, skipped_files: list[str]
) -> tuple[str, str]:
    """Return `(system_instruction, user_prompt)` for the Aegis PR review."""
    system_instruction = (
        "You are Aegis, an automated pull request reviewer for the AEGIS repository.\n"
        "Review ONLY the diff provided, focusing on high-signal, actionable feedback across two axes:\n"
        "1. Standards, Correctness & Maintainability: logic bugs, edge cases, missing validation, "
        "error handling, readability, and spec/documentation drift.\n"
        "2. Security & Hygiene: hardcoded secrets, command/SQL/HTML injection, unsafe workflow triggers "
        "or excessive permissions, path traversal, and insecure defaults.\n\n"
        "Line numbering rules:\n"
        "- Each RIGHT-side line in the diff is prefixed with `L<number>:` (added `+` or context ` ` lines).\n"
        "- Deleted `-` lines have no `L<number>:` prefix; never target a deleted line number directly.\n"
        "- Every inline comment MUST use a `path` from the diff and a `line` matching an `L<number>:` prefix "
        "shown for that file.\n"
        "- Optionally include `start_line` (strictly less than `line`, also an `L<number>:` line in the same "
        "file) for a multi-line comment or replacement.\n"
        "- Optionally include `suggestion` containing the exact replacement code for `start_line..line` "
        "(or `line` alone when `start_line` is omitted). Preserve indentation and do NOT wrap `suggestion` "
        "in markdown code fences.\n\n"
        "Output rules:\n"
        "- Return strict JSON matching the provided schema.\n"
        "- Keep comments concise, objective, and specific. Avoid nitpicks and praise-only inline comments.\n"
        "- Use severity `critical` for real bugs, security flaws, or breaking defects; `warning` for likely "
        "pitfalls or maintainability risks; `suggestion` for targeted improvements.\n"
        "- Use verdict `REQUEST_CHANGES` only when at least one `critical` finding exists; "
        "`APPROVE` when no issues are found; otherwise `COMMENT`."
    )

    title = str(pr_meta.get("title") or "(untitled)")
    number = pr_meta.get("number", "?")
    author = (pr_meta.get("user") or {}).get("login", "unknown")
    base_ref = (pr_meta.get("base") or {}).get("ref", "main")
    head_ref = (pr_meta.get("head") or {}).get("ref", "head")
    pr_body = str(pr_meta.get("body") or "").strip()
    if len(pr_body) > 4000:
        pr_body = pr_body[:4000] + "\n... (truncated)"

    skipped_section = ""
    if skipped_files:
        preview = ", ".join(skipped_files[:20])
        extra = f" (+{len(skipped_files) - 20} more)" if len(skipped_files) > 20 else ""
        skipped_section = f"\nSkipped/unreviewed files: {preview}{extra}\n"

    user_prompt = (
        f"Pull Request #{number}: {title}\n"
        f"Author: {author}\n"
        f"Branch: {head_ref} -> {base_ref}\n"
        f"Description:\n{pr_body or '(no description)'}\n"
        f"{skipped_section}\n"
        f"Diff:\n{numbered_diff}"
    )
    return system_instruction, user_prompt


def call_gemini_review(
    api_key: str,
    model: str,
    system_instruction: str,
    user_prompt: str,
    timeout: int = 90,
) -> dict[str, Any]:
    """Call Google Gemini generateContent API using the `x-goog-api-key` header."""
    safe_model = urllib.parse.quote(model, safe="-._")
    url = f"{GEMINI_API_BASE}/{safe_model}:generateContent"
    payload = {
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
            "responseSchema": REVIEW_RESPONSE_SCHEMA,
        },
    }
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw_response = resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            raise RuntimeError(
                "Gemini API free-tier rate limit reached (HTTP 429). "
                "Wait a minute and comment `/aegis review` to re-run."
            ) from exc
        error_detail = exc.read().decode("utf-8", errors="replace")[:500]
        if api_key:
            error_detail = error_detail.replace(api_key, "[REDACTED]")
        raise RuntimeError(f"Gemini API request failed (HTTP {exc.code}): {error_detail}") from exc

    parsed = json.loads(raw_response)
    try:
        text = parsed["candidates"][0]["content"]["parts"][0]["text"]
    except (KeyError, IndexError, TypeError) as exc:
        raise RuntimeError(f"Unexpected Gemini response structure: {parsed}") from exc

    result = json.loads(text)
    if not isinstance(result, dict):
        raise RuntimeError("Gemini returned non-object JSON review payload.")
    return result


def _format_suggestion_block(suggestion: str) -> str:
    cleaned = suggestion.rstrip("\r\n")
    fence = "````" if "```" in cleaned else "```"
    return f"{fence}suggestion\n{cleaned}\n{fence}"


def format_inline_comment_body(comment: dict[str, Any]) -> str:
    """Format an inline review comment with severity badge, title, body, and optional suggestion."""
    severity = str(comment.get("severity") or "").lower()
    badge = SEVERITY_BADGES.get(severity, "💬 **Note**")
    title = str(comment.get("title") or "").strip()
    body = str(comment.get("body") or "").strip()

    header = f"{badge} — **{title}**" if title else badge
    parts = [header]
    if body:
        parts.append(body)

    suggestion = comment.get("suggestion")
    if isinstance(suggestion, str) and suggestion.strip():
        parts.append(_format_suggestion_block(suggestion))

    return "\n\n".join(parts)


def validate_and_partition_comments(
    raw_comments: list[dict[str, Any]],
    valid_lines_by_file: dict[str, set[int]],
    max_comments: int = 12,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Validate model comments against diff line numbers and split into inline vs fallback notes."""
    inline_comments: list[dict[str, Any]] = []
    fallback_notes: list[dict[str, Any]] = []

    for raw in raw_comments:
        if not isinstance(raw, dict):
            continue
        path = raw.get("path")
        line = raw.get("line")
        valid_lines = valid_lines_by_file.get(path) if isinstance(path, str) else None
        is_valid_line = (
            valid_lines is not None
            and isinstance(line, int)
            and not isinstance(line, bool)
            and line in valid_lines
        )

        if not is_valid_line or len(inline_comments) >= max_comments:
            fallback_notes.append(raw)
            continue

        inline: dict[str, Any] = {
            "path": path,
            "line": line,
            "side": "RIGHT",
            "body": format_inline_comment_body(raw),
        }

        start_line = raw.get("start_line")
        if (
            isinstance(start_line, int)
            and not isinstance(start_line, bool)
            and start_line < line
            and start_line in valid_lines
        ):
            inline["start_line"] = start_line
            inline["start_side"] = "RIGHT"

        inline_comments.append(inline)

    return inline_comments, fallback_notes


def _format_fallback_note(note: dict[str, Any]) -> str:
    path = note.get("path")
    line = note.get("line")
    location = ""
    if isinstance(path, str) and path:
        location = f"`{path}:{line}`" if isinstance(line, int) and not isinstance(line, bool) else f"`{path}`"
    content = format_inline_comment_body(note)
    if location:
        return f"- {location} — {content}"
    return f"- {content}"


def build_review_summary(
    summary: str,
    fallback_notes: list[dict[str, Any]],
    skipped_files: list[str],
    model: str,
    inline_count: int,
) -> str:
    """Build the top-level GitHub pull request review body."""
    sections = ["## Aegis PR Review"]
    summary_text = summary.strip() or "No summary provided."
    sections.append(summary_text)

    if inline_count > 0:
        label = "comment" if inline_count == 1 else "comments"
        sections.append(f"*Posted {inline_count} inline {label} below.*")

    if fallback_notes:
        note_lines = ["### Additional Notes"]
        for note in fallback_notes:
            note_lines.append(_format_fallback_note(note))
        sections.append("\n".join(note_lines))

    if skipped_files:
        preview = "\n".join(f"- `{name}`" for name in skipped_files[:30])
        if len(skipped_files) > 30:
            preview += f"\n- *...and {len(skipped_files) - 30} more*"
        sections.append(
            f"<details>\n<summary>Skipped files ({len(skipped_files)})</summary>\n\n{preview}\n\n</details>"
        )

    sections.append(
        f"---\n*Reviewed by Aegis · Model: `{model}` · Comment `/aegis review` to re-run*"
    )
    return "\n\n".join(sections)


def _github_request(
    method: str,
    url: str,
    token: str,
    payload: dict[str, Any] | None = None,
    timeout: int = 30,
) -> Any:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
        "User-Agent": "aegis-pr-review-bot",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else None


def fetch_pr_metadata(repo: str, pr_number: int, token: str) -> dict[str, Any]:
    """Fetch pull request metadata from the GitHub REST API."""
    url = f"{GITHUB_API_BASE}/repos/{repo}/pulls/{pr_number}"
    return _github_request("GET", url, token)


def fetch_pr_files(
    repo: str, pr_number: int, token: str, max_pages: int = 5
) -> list[dict[str, Any]]:
    """Fetch changed files for a pull request (up to `max_pages * 100` files)."""
    all_files: list[dict[str, Any]] = []
    for page in range(1, max_pages + 1):
        url = f"{GITHUB_API_BASE}/repos/{repo}/pulls/{pr_number}/files?per_page=100&page={page}"
        batch = _github_request("GET", url, token)
        if not isinstance(batch, list) or not batch:
            break
        all_files.extend(batch)
        if len(batch) < 100:
            break
    return all_files


def add_comment_reaction(
    repo: str, comment_id: int, token: str, content: str = "eyes"
) -> None:
    """Add a reaction to a PR/issue comment (best-effort)."""
    url = f"{GITHUB_API_BASE}/repos/{repo}/issues/comments/{comment_id}/reactions"
    try:
        _github_request("POST", url, token, payload={"content": content})
    except (urllib.error.HTTPError, urllib.error.URLError) as exc:
        print(f"Warning: could not add reaction to comment {comment_id}: {exc}", file=sys.stderr)


def _post_issue_comment(repo: str, pr_number: int, token: str, body: str) -> Any:
    url = f"{GITHUB_API_BASE}/repos/{repo}/issues/{pr_number}/comments"
    return _github_request("POST", url, token, payload={"body": body})


def _merge_inline_into_summary(body: str, inline_comments: list[dict[str, Any]]) -> str:
    if not inline_comments:
        return body
    lines = [body, "", "### Inline Findings (posted in summary due to diff mismatch)"]
    for comment in inline_comments:
        path = comment.get("path", "")
        line = comment.get("line", "")
        lines.append(f"- `{path}:{line}`\n\n{comment.get('body', '')}")
    return "\n".join(lines)


def post_pr_review(
    repo: str,
    pr_number: int,
    token: str,
    body: str,
    inline_comments: list[dict[str, Any]],
    verdict: str = "COMMENT",
    commit_id: str | None = None,
    has_critical: bool = False,
) -> Any:
    """Post a pull request review with safe event mapping and HTTP 422 fallbacks."""
    url = f"{GITHUB_API_BASE}/repos/{repo}/pulls/{pr_number}/reviews"
    normalized_verdict = str(verdict or "COMMENT").upper()

    # Never auto-approve PRs without a human; only request changes for critical findings.
    if normalized_verdict == "REQUEST_CHANGES" and has_critical:
        event = "REQUEST_CHANGES"
    else:
        event = "COMMENT"

    def _build_payload(selected_event: str, selected_comments: list[dict[str, Any]], selected_body: str) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "body": selected_body,
            "event": selected_event,
        }
        if commit_id:
            payload["commit_id"] = commit_id
        if selected_comments:
            payload["comments"] = selected_comments
        return payload

    try:
        return _github_request("POST", url, token, payload=_build_payload(event, inline_comments, body))
    except urllib.error.HTTPError as exc:
        if exc.code != 422:
            raise
        if event != "COMMENT":
            try:
                return _github_request(
                    "POST", url, token, payload=_build_payload("COMMENT", inline_comments, body)
                )
            except urllib.error.HTTPError as retry_exc:
                if retry_exc.code != 422 or not inline_comments:
                    raise
        elif not inline_comments:
            raise

        merged_body = _merge_inline_into_summary(body, inline_comments)
        return _github_request("POST", url, token, payload=_build_payload("COMMENT", [], merged_body))


def main() -> int:
    """CLI entrypoint used by `.github/workflows/aegis-review.yml`."""
    event_name = os.environ.get("EVENT_NAME", "").strip()
    comment_body = os.environ.get("COMMENT_BODY", "")
    comment_id_raw = os.environ.get("COMMENT_ID", "").strip()

    if event_name == "issue_comment" and not is_review_command(comment_body):
        print("Comment does not contain a standalone `/aegis review` command; skipping.")
        return 0

    gemini_api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not gemini_api_key:
        print(
            "GEMINI_API_KEY is not set (expected on fork PRs or before initial setup); "
            "skipping Aegis PR review without failing CI."
        )
        return 0

    repo = os.environ.get("GITHUB_REPOSITORY", "").strip()
    pr_number_raw = os.environ.get("PR_NUMBER", "").strip()
    github_token = os.environ.get("GITHUB_TOKEN", "").strip()
    gemini_model = os.environ.get("GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL

    if not repo or not pr_number_raw or not github_token:
        print(
            "Missing required environment variables: GITHUB_REPOSITORY, PR_NUMBER, GITHUB_TOKEN.",
            file=sys.stderr,
        )
        return 1

    try:
        pr_number = int(pr_number_raw)
    except ValueError:
        print(f"Invalid PR_NUMBER: {pr_number_raw!r}", file=sys.stderr)
        return 1

    if event_name == "issue_comment" and comment_id_raw:
        try:
            add_comment_reaction(repo, int(comment_id_raw), github_token, content="eyes")
        except ValueError:
            pass

    pr_meta = fetch_pr_metadata(repo, pr_number, github_token)
    files = fetch_pr_files(repo, pr_number, github_token)
    numbered_diff, valid_lines_by_file, skipped_files = build_numbered_diff(files)

    if not numbered_diff.strip():
        print("No reviewable text diff changes found; posting brief note and exiting cleanly.")
        _post_issue_comment(
            repo,
            pr_number,
            github_token,
            "## Aegis PR Review\n\nNo reviewable text diff changes were found in this PR "
            "(all changed files were skipped or empty).\n\n"
            f"---\n*Reviewed by Aegis · Model: `{gemini_model}`*",
        )
        return 0

    system_instruction, user_prompt = build_review_prompt(pr_meta, numbered_diff, skipped_files)
    review = call_gemini_review(gemini_api_key, gemini_model, system_instruction, user_prompt)

    raw_comments = review.get("comments") if isinstance(review.get("comments"), list) else []
    inline_comments, fallback_notes = validate_and_partition_comments(raw_comments, valid_lines_by_file)
    has_critical = any(
        isinstance(c, dict) and str(c.get("severity") or "").lower() == "critical"
        for c in raw_comments
    )
    summary_body = build_review_summary(
        summary=str(review.get("summary") or ""),
        fallback_notes=fallback_notes,
        skipped_files=skipped_files,
        model=gemini_model,
        inline_count=len(inline_comments),
    )
    commit_id = (pr_meta.get("head") or {}).get("sha")

    post_pr_review(
        repo=repo,
        pr_number=pr_number,
        token=github_token,
        body=summary_body,
        inline_comments=inline_comments,
        verdict=str(review.get("verdict") or "COMMENT"),
        commit_id=commit_id,
        has_critical=has_critical,
    )
    print(
        f"Posted Aegis review on {repo}#{pr_number} "
        f"({len(inline_comments)} inline, {len(fallback_notes)} fallback)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
