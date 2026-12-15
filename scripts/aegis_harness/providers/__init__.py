"""BacklogProvider abstract seam and provider factory."""

from __future__ import annotations

from abc import ABC, abstractmethod
from pathlib import Path
from typing import Optional

from ..config import ConfigError, HarnessConfig
from ..models import ReadyTicket
from ..runner import CommandRunner
from ..workspace import WorkspaceManager


class BacklogProvider(ABC):
    """Narrow 6-operation Backlog Provider seam (Spec #5 Section 1.3)."""

    @property
    @abstractmethod
    def name(self) -> str:
        """Provider identifier (`'local_markdown'` or `'github'`)."""

    @property
    @abstractmethod
    def supports_remote_push(self) -> bool:
        """Whether the provider pushes Ticket/Reflect branches to `origin` and opens PRs."""

    @abstractmethod
    def preflight(self) -> None:
        """Fail-fast provider startup validation (raises ConfigError on failure)."""

    @abstractmethod
    def list_ready_tickets(
        self,
        base_ref: str,
        ticket_id: Optional[str] = None,
    ) -> list[ReadyTicket]:
        """Reconcile state if needed, enforce readiness gates, and return ordered Ready Tickets."""

    @abstractmethod
    def claim_ticket(self, ticket: ReadyTicket) -> None:
        """Mark Ticket in progress in the provider's state store."""

    @abstractmethod
    def publish_draft_pr(
        self,
        ticket: ReadyTicket,
        branch: str,
        base_branch: str,
        attempt_summary: str,
    ) -> Optional[str]:
        """Open or update Draft PR on remote providers; return PR ref or None."""

    @abstractmethod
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
        """Mark verified Ticket ready for human merge without auto-merging."""

    @abstractmethod
    def escalate_ticket(
        self,
        ticket: ReadyTicket,
        reason: str,
        run_record_path: Path,
        worktree_path: Optional[Path],
        pr_ref: Optional[str],
        latest_review_path: Optional[str],
    ) -> None:
        """Perform provider-specific human Escalation handoff."""

    @abstractmethod
    def publish_reflect_pr(
        self,
        ticket: ReadyTicket,
        branch: str,
        base_branch: str,
        summary: str,
        files_changed: list[str],
    ) -> Optional[str]:
        """Publish Reflect Draft PR on GitHub or record local reflect branch in state.json."""


def create_provider(
    config: HarnessConfig,
    workspace: WorkspaceManager,
    command_runner: CommandRunner,
) -> BacklogProvider:
    """Instantiate the configured BacklogProvider adapter."""
    if config.provider == "local_markdown":
        from .local_markdown import LocalMarkdownProvider

        return LocalMarkdownProvider(config=config, workspace=workspace)
    if config.provider == "github":
        from .github import GitHubProvider

        return GitHubProvider(
            config=config,
            workspace=workspace,
            command_runner=command_runner,
        )
    raise ConfigError(f"Unsupported backlog provider: {config.provider!r}")
