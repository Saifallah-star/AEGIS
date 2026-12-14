"""StageRunner invoking `agy -p` with strict sandbox, flag, timeout, and schema checks."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Optional, Sequence

from .config import parse_duration_seconds
from .models import (
    REASON_INVALID_STAGE_OUTPUT,
    REASON_STAGE_TIMEOUT,
    StageOutcome,
)
from .runner import CommandRunner
from .schema_validator import load_schema, validate_against_schema

FORBIDDEN_AGY_FLAGS = frozenset(
    {
        "-c",
        "--continue",
        "-r",
        "--conversation",
        "--resume",
        "--dangerously-skip-permissions",
    }
)

WATCHDOG_GRACE_SECONDS = 30.0

_STAGE_SCHEMA_FILES = {
    "execute": "execute_result.schema.json",
    "quality": "quality_verdict.schema.json",
    "reflect": "reflect_result.schema.json",
}


def get_schema_path(stage: str) -> Path:
    """Return absolute path to the bundled JSON schema for `stage`."""
    filename = _STAGE_SCHEMA_FILES.get(stage)
    if filename is None:
        raise ValueError(f"Unknown stage {stage!r}; expected one of {sorted(_STAGE_SCHEMA_FILES)}")
    return Path(__file__).resolve().parent / "schemas" / filename


def assert_no_forbidden_flags(argv: Sequence[str]) -> None:
    """Defense-in-depth check ensuring forbidden `agy` flags are never passed."""
    for token in argv[1:]:
        if token in FORBIDDEN_AGY_FLAGS:
            raise ValueError(f"Forbidden agy flag detected: {token!r}")
        for forbidden in FORBIDDEN_AGY_FLAGS:
            if token.startswith(forbidden + "="):
                raise ValueError(f"Forbidden agy flag detected: {token!r}")


def _extract_telemetry(envelope: Optional[dict[str, Any]]) -> tuple[Optional[str], float, int, dict[str, Any]]:
    if not isinstance(envelope, dict):
        return None, 0.0, 0, {}
    conv_id = envelope.get("conversation_id")
    conv_str = conv_id if isinstance(conv_id, str) and conv_id.strip() else None
    raw_dur = envelope.get("duration_seconds", 0.0)
    duration = float(raw_dur) if isinstance(raw_dur, (int, float)) and not isinstance(raw_dur, bool) else 0.0
    raw_turns = envelope.get("num_turns", 0)
    num_turns = int(raw_turns) if isinstance(raw_turns, int) and not isinstance(raw_turns, bool) else 0
    raw_usage = envelope.get("usage")
    usage = dict(raw_usage) if isinstance(raw_usage, dict) else {}
    return conv_str, duration, num_turns, usage


class StageRunner:
    """Executes `Execute`, `Quality`, and `Reflect` stages through `CommandRunner`."""

    def __init__(
        self,
        command_runner: CommandRunner,
        *,
        agy_bin: str = "agy",
        watchdog_grace_seconds: float = WATCHDOG_GRACE_SECONDS,
    ) -> None:
        self.command_runner = command_runner
        self.agy_bin = agy_bin
        self.watchdog_grace_seconds = watchdog_grace_seconds

    def build_argv(
        self,
        *,
        prompt: str,
        schema_path: Path,
        timeout_str: str,
        sandboxed: bool,
    ) -> list[str]:
        argv = [self.agy_bin]
        if sandboxed:
            argv.append("--sandbox")
        argv.extend(
            [
                "--mode",
                "auto",
                "--print-timeout",
                timeout_str,
                "--output-format",
                "json",
                "--json-schema",
                str(schema_path),
                f"--prompt={prompt}",
            ]
        )
        assert_no_forbidden_flags(argv)
        return argv

    def run_stage(
        self,
        *,
        stage: str,
        worktree_path: Path,
        prompt: str,
        timeout_str: str,
        sandboxed: bool,
        schema_path: Optional[Path] = None,
    ) -> StageOutcome:
        if stage in ("quality", "reflect") and not sandboxed:
            raise ValueError(f"Stage {stage!r} MUST always run with sandboxed=True.")

        resolved_schema_path = schema_path or get_schema_path(stage)
        schema = load_schema(resolved_schema_path)
        timeout_seconds = parse_duration_seconds(timeout_str)
        argv = self.build_argv(
            prompt=prompt,
            schema_path=resolved_schema_path,
            timeout_str=timeout_str,
            sandboxed=sandboxed,
        )

        watchdog_timeout = float(timeout_seconds) + float(self.watchdog_grace_seconds)
        result = self.command_runner.run(argv, cwd=worktree_path, timeout=watchdog_timeout)

        # 1. Host safety watchdog timeout
        if result.timed_out:
            return StageOutcome(
                stage=stage,
                ok=False,
                classification=REASON_STAGE_TIMEOUT,
                error=f"Host safety watchdog expired after {watchdog_timeout:.0f}s.",
                raw_exit_code=result.returncode,
            )

        # Parse outer JSON envelope (best-effort so timeout classification sees finished_reason)
        envelope: Optional[dict[str, Any]] = None
        stdout_stripped = (result.stdout or "").strip()
        if stdout_stripped:
            try:
                parsed = json.loads(stdout_stripped)
                if isinstance(parsed, dict):
                    envelope = parsed
            except json.JSONDecodeError:
                envelope = None

        conv_id, duration_seconds, num_turns, usage = _extract_telemetry(envelope)

        # 2. Deterministic timeout classification (Spec #5 Section 3.3)
        if envelope is not None and envelope.get("finished_reason") == "print_timeout":
            return StageOutcome(
                stage=stage,
                ok=False,
                classification=REASON_STAGE_TIMEOUT,
                conversation_id=conv_id,
                duration_seconds=duration_seconds,
                num_turns=num_turns,
                usage=usage,
                error=str(envelope.get("error") or "agy reported finished_reason=print_timeout"),
                raw_exit_code=result.returncode,
            )

        if result.returncode == 3 and (
            "print_timeout" in (result.stderr or "")
            or (envelope is not None and "print_timeout" in json.dumps(envelope))
        ):
            return StageOutcome(
                stage=stage,
                ok=False,
                classification=REASON_STAGE_TIMEOUT,
                conversation_id=conv_id,
                duration_seconds=duration_seconds,
                num_turns=num_turns,
                usage=usage,
                error=(result.stderr or "agy exited with code 3 (print_timeout)").strip(),
                raw_exit_code=result.returncode,
            )

        # 3. Non-zero exit code -> invalid_stage_output
        if result.returncode != 0:
            err_msg = (
                (envelope.get("error") if isinstance(envelope, dict) else None)
                or (result.stderr or "").strip()
                or f"agy exited with non-zero status {result.returncode}"
            )
            return StageOutcome(
                stage=stage,
                ok=False,
                classification=REASON_INVALID_STAGE_OUTPUT,
                conversation_id=conv_id,
                duration_seconds=duration_seconds,
                num_turns=num_turns,
                usage=usage,
                error=str(err_msg),
                raw_exit_code=result.returncode,
            )

        # 4. Outer envelope validity
        if envelope is None:
            return StageOutcome(
                stage=stage,
                ok=False,
                classification=REASON_INVALID_STAGE_OUTPUT,
                error="agy stdout was not a valid JSON object envelope.",
                raw_exit_code=result.returncode,
            )

        if envelope.get("status") != "SUCCESS":
            return StageOutcome(
                stage=stage,
                ok=False,
                classification=REASON_INVALID_STAGE_OUTPUT,
                conversation_id=conv_id,
                duration_seconds=duration_seconds,
                num_turns=num_turns,
                usage=usage,
                error=f"Envelope status was {envelope.get('status')!r}, expected 'SUCCESS'.",
                raw_exit_code=result.returncode,
            )

        if not conv_id:
            return StageOutcome(
                stage=stage,
                ok=False,
                classification=REASON_INVALID_STAGE_OUTPUT,
                duration_seconds=duration_seconds,
                num_turns=num_turns,
                usage=usage,
                error="Missing or empty conversation_id in agy envelope.",
                raw_exit_code=result.returncode,
            )

        structured = envelope.get("structured_output")
        if not isinstance(structured, dict):
            return StageOutcome(
                stage=stage,
                ok=False,
                classification=REASON_INVALID_STAGE_OUTPUT,
                conversation_id=conv_id,
                duration_seconds=duration_seconds,
                num_turns=num_turns,
                usage=usage,
                error="Missing or non-object 'structured_output' in agy envelope.",
                raw_exit_code=result.returncode,
            )

        schema_errors = validate_against_schema(structured, schema)
        if schema_errors:
            return StageOutcome(
                stage=stage,
                ok=False,
                classification=REASON_INVALID_STAGE_OUTPUT,
                conversation_id=conv_id,
                duration_seconds=duration_seconds,
                num_turns=num_turns,
                usage=usage,
                error=f"structured_output failed schema validation: {'; '.join(schema_errors)}",
                raw_exit_code=result.returncode,
            )

        return StageOutcome(
            stage=stage,
            ok=True,
            classification="success",
            structured_output=structured,
            conversation_id=conv_id,
            duration_seconds=duration_seconds,
            num_turns=num_turns,
            usage=usage,
            raw_exit_code=result.returncode,
        )
