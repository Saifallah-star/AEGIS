"""Configuration loading, duration parsing, and startup preflight checks."""

from __future__ import annotations

from dataclasses import dataclass, field
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
from typing import Any, Optional

DURATION_RE = re.compile(r"^[1-9][0-9]*(s|m|h)$")
VALID_PROVIDERS = frozenset({"github", "local_markdown"})


class ConfigError(Exception):
    """Raised when `.aegis/harness.json` or startup preflight is invalid."""


def _is_strict_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def parse_duration_seconds(value: Any) -> int:
    """Parse duration string matching `^[1-9][0-9]*(s|m|h)$` into seconds."""
    if not isinstance(value, str) or not DURATION_RE.fullmatch(value):
        raise ConfigError(
            f"Invalid duration {value!r}: must match ^[1-9][0-9]*(s|m|h)$ (e.g. '30s', '20m', '1h')."
        )
    unit = value[-1]
    amount = int(value[:-1])
    multiplier = {"s": 1, "m": 60, "h": 3600}[unit]
    return amount * multiplier


@dataclass(frozen=True)
class LabelsConfig:
    ready: str = "ready-for-agent"
    in_progress: str = "in-progress"
    human: str = "ready-for-human"
    escalated: str = "escalated"
    resume: str = "resume"


@dataclass(frozen=True)
class TimeoutsConfig:
    execute: str = "20m"
    quality: str = "10m"
    reflect: str = "5m"

    def seconds_for(self, stage: str) -> int:
        if stage == "execute":
            return parse_duration_seconds(self.execute)
        if stage == "quality":
            return parse_duration_seconds(self.quality)
        if stage == "reflect":
            return parse_duration_seconds(self.reflect)
        raise ValueError(f"Unknown stage: {stage!r}")


@dataclass(frozen=True)
class HarnessConfig:
    provider: str
    base_branch: str = "main"
    maintainers: list[str] = field(default_factory=list)
    local_tickets_dir: str = ".scratch"
    labels: LabelsConfig = field(default_factory=LabelsConfig)
    max_parallel_worktrees: int = 2
    retry_budget: int = 2
    poll_interval_seconds: int = 30
    heartbeat_interval_seconds: int = 15
    allow_network_in_execute: bool = False
    timeouts: TimeoutsConfig = field(default_factory=TimeoutsConfig)


def _require_non_empty_str(value: Any, field_name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ConfigError(f"Config field '{field_name}' must be a non-empty string.")
    return value.strip()


def _validate_relative_repo_dir(value: Any, field_name: str, repo_root: Path) -> str:
    raw = _require_non_empty_str(value, field_name)
    if "\\" in raw or os.path.isabs(raw) or Path(raw).is_absolute():
        raise ConfigError(f"Config field '{field_name}' must be a repo-relative POSIX path: {raw!r}")
    parts = PurePosixPath(raw).parts
    if not parts or ".." in parts:
        raise ConfigError(f"Config field '{field_name}' must not escape repo root: {raw!r}")
    normalized = PurePosixPath(raw).as_posix().strip("/")
    if not normalized or normalized == ".":
        raise ConfigError(f"Config field '{field_name}' must reference a subdirectory: {raw!r}")
    repo_real = os.path.realpath(repo_root)
    candidate_real = os.path.realpath(repo_root / normalized)
    if os.path.commonpath([repo_real, candidate_real]) != repo_real or candidate_real == repo_real:
        raise ConfigError(f"Config field '{field_name}' resolves outside repository root: {raw!r}")
    return normalized


def load_config(repo_root: Path) -> HarnessConfig:
    """Load and strictly validate `<repo_root>/.aegis/harness.json`."""
    config_path = repo_root / ".aegis" / "harness.json"
    if not config_path.is_file():
        raise ConfigError(
            f"Missing harness configuration at {config_path}. "
            "Run `/aegis-setup` or create `.aegis/harness.json`."
        )
    try:
        raw_text = config_path.read_text(encoding="utf-8")
        data = json.loads(raw_text)
    except (OSError, json.JSONDecodeError) as exc:
        raise ConfigError(f"Failed to read/parse {config_path}: {exc}") from exc

    if not isinstance(data, dict):
        raise ConfigError(f"{config_path} must contain a JSON object.")

    provider = data.get("provider")
    if not isinstance(provider, str) or provider not in VALID_PROVIDERS:
        raise ConfigError(
            f"Config field 'provider' must be one of {sorted(VALID_PROVIDERS)}, got {provider!r}."
        )

    base_branch = _require_non_empty_str(data.get("base_branch", "main"), "base_branch")

    maintainers_raw = data.get("maintainers", [])
    if not isinstance(maintainers_raw, list) or not all(
        isinstance(m, str) and m.strip() for m in maintainers_raw
    ):
        raise ConfigError("Config field 'maintainers' must be a list of non-empty strings.")
    maintainers = [m.strip() for m in maintainers_raw]
    if provider == "github" and not maintainers:
        raise ConfigError(
            "Config field 'maintainers' MUST be a non-empty list when provider is 'github' (fail-closed)."
        )

    local_tickets_dir = _validate_relative_repo_dir(
        data.get("local_tickets_dir", ".scratch"),
        "local_tickets_dir",
        repo_root,
    )

    labels_raw = data.get("labels", {})
    if not isinstance(labels_raw, dict):
        raise ConfigError("Config field 'labels' must be a JSON object.")
    labels = LabelsConfig(
        ready=_require_non_empty_str(labels_raw.get("ready", "ready-for-agent"), "labels.ready"),
        in_progress=_require_non_empty_str(
            labels_raw.get("in_progress", "in-progress"), "labels.in_progress"
        ),
        human=_require_non_empty_str(labels_raw.get("human", "ready-for-human"), "labels.human"),
        escalated=_require_non_empty_str(
            labels_raw.get("escalated", "escalated"), "labels.escalated"
        ),
        resume=_require_non_empty_str(labels_raw.get("resume", "resume"), "labels.resume"),
    )

    max_parallel = data.get("max_parallel_worktrees", 2)
    if not _is_strict_int(max_parallel) or max_parallel < 1:
        raise ConfigError("Config field 'max_parallel_worktrees' must be an integer >= 1.")

    retry_budget = data.get("retry_budget", 2)
    if not _is_strict_int(retry_budget) or retry_budget < 0:
        raise ConfigError("Config field 'retry_budget' must be an integer >= 0.")

    poll_interval = data.get("poll_interval_seconds", 30)
    if not _is_strict_int(poll_interval) or poll_interval < 1:
        raise ConfigError("Config field 'poll_interval_seconds' must be an integer >= 1.")

    heartbeat_interval = data.get("heartbeat_interval_seconds", 15)
    if not _is_strict_int(heartbeat_interval) or heartbeat_interval < 1:
        raise ConfigError("Config field 'heartbeat_interval_seconds' must be an integer >= 1.")

    allow_network = data.get("allow_network_in_execute", False)
    if not isinstance(allow_network, bool):
        raise ConfigError("Config field 'allow_network_in_execute' must be a boolean.")

    timeouts_raw = data.get("timeouts", {})
    if not isinstance(timeouts_raw, dict):
        raise ConfigError("Config field 'timeouts' must be a JSON object.")
    t_execute = timeouts_raw.get("execute", "20m")
    t_quality = timeouts_raw.get("quality", "10m")
    t_reflect = timeouts_raw.get("reflect", "5m")
    parse_duration_seconds(t_execute)
    parse_duration_seconds(t_quality)
    parse_duration_seconds(t_reflect)
    timeouts = TimeoutsConfig(execute=t_execute, quality=t_quality, reflect=t_reflect)

    return HarnessConfig(
        provider=provider,
        base_branch=base_branch,
        maintainers=maintainers,
        local_tickets_dir=local_tickets_dir,
        labels=labels,
        max_parallel_worktrees=max_parallel,
        retry_budget=retry_budget,
        poll_interval_seconds=poll_interval,
        heartbeat_interval_seconds=heartbeat_interval,
        allow_network_in_execute=allow_network,
        timeouts=timeouts,
    )


def check_git_identity(repo_root: Path) -> None:
    """Verify git `user.name` and `user.email` are configured for host-owned commits."""
    missing: list[str] = []
    for key in ("user.name", "user.email"):
        try:
            proc = subprocess.run(
                ["git", "config", key],
                cwd=str(repo_root),
                capture_output=True,
                text=True,
                check=False,
            )
        except OSError as exc:
            raise ConfigError(
                f"Failed to execute 'git' while verifying git identity ({key}): {exc}"
            ) from exc
        if proc.returncode != 0 or not proc.stdout.strip():
            missing.append(key)
    if missing:
        raise ConfigError(
            f"Missing required git identity configuration: {', '.join(missing)}. "
            "Configure `git config user.name` and `git config user.email` before running the Harness."
        )


def run_preflight(repo_root: Path, config: HarnessConfig, provider: Optional[Any] = None) -> None:
    """Execute mandatory startup preflight checks (git identity + provider preflight)."""
    check_git_identity(repo_root)
    if provider is not None:
        provider.preflight()
