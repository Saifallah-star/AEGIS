import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { AppRoutes } from "../App";
import { catalog } from "../lib/catalog";

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location-probe">
      {location.pathname}
      {location.search}
      {location.hash}
    </output>
  );
}

function renderCatalog(initialEntry = "/catalog") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
      <LocationProbe />
    </MemoryRouter>
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("CatalogPage (#17): Skills & Agents Catalog", () => {
  it("renders Skills tab by default with accessible tablist and all build-time synced skills", () => {
    renderCatalog("/catalog");

    const tablist = screen.getByRole("tablist", { name: /Catalog views/i });
    const skillsTab = within(tablist).getByRole("tab", { name: /Skills/i });
    const agentsTab = within(tablist).getByRole("tab", { name: /Subagents/i });

    expect(skillsTab).toHaveAttribute("aria-selected", "true");
    expect(agentsTab).toHaveAttribute("aria-selected", "false");

    const panel = screen.getByRole("tabpanel");
    expect(panel).toBeInTheDocument();

    // Every skill in generated catalog is rendered with token badge and description
    for (const skill of catalog.skills) {
      const card = document.getElementById(skill.id);
      expect(card).not.toBeNull();
      const cardScope = within(card!);
      expect(cardScope.getByText(skill.name)).toBeInTheDocument();
      expect(cardScope.getByText(`~${skill.indexTokens} tok`)).toBeInTheDocument();
      if (skill.subagents.length === 0) {
        expect(cardScope.getByText("Direct / Orchestrator")).toBeInTheDocument();
      } else {
        for (const ownerId of skill.subagents) {
          expect(cardScope.getByRole("link", { name: ownerId })).toHaveAttribute(
            "href",
            `/agents/${ownerId}`
          );
        }
      }
    }

    expect(
      screen.getByText(
        new RegExp(`Showing ${catalog.totals.skillCount} of ${catalog.totals.skillCount} skills`, "i")
      )
    ).toBeInTheDocument();
  });

  it("switches between Skills and Subagents tabs via click and keyboard and syncs URL query param", async () => {
    const user = userEvent.setup();
    renderCatalog("/catalog");

    const skillsTab = screen.getByRole("tab", { name: /Skills/i });
    const agentsTab = screen.getByRole("tab", { name: /Subagents/i });

    // Click to switch to Subagents
    await user.click(agentsTab);
    expect(agentsTab).toHaveAttribute("aria-selected", "true");
    expect(skillsTab).toHaveAttribute("aria-selected", "false");
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/catalog?tab=agents"
    );

    // Keyboard ArrowLeft switches back to Skills
    agentsTab.focus();
    await user.keyboard("{ArrowLeft}");
    expect(skillsTab).toHaveAttribute("aria-selected", "true");
    expect(skillsTab).toHaveFocus();
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/catalog?tab=skills"
    );

    // Keyboard ArrowRight switches back to Subagents
    await user.keyboard("{ArrowRight}");
    expect(agentsTab).toHaveAttribute("aria-selected", "true");
    expect(agentsTab).toHaveFocus();
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/catalog?tab=agents"
    );

    // Home returns to first tab (Skills)
    await user.keyboard("{Home}");
    expect(skillsTab).toHaveAttribute("aria-selected", "true");
    expect(skillsTab).toHaveFocus();

    // End moves to last tab (Subagents)
    await user.keyboard("{End}");
    expect(agentsTab).toHaveAttribute("aria-selected", "true");
    expect(agentsTab).toHaveFocus();
  });

  it("filters Skills by keyword, category chip, and subagent dropdown including Direct / Orchestrator", async () => {
    const user = userEvent.setup();
    renderCatalog("/catalog");

    // Category filter chips include All + every category in catalog
    const categories = Array.from(new Set(catalog.skills.map((s) => s.category)));
    const categoryGroup = screen.getByRole("group", { name: /Filter by category/i });
    expect(within(categoryGroup).getByRole("button", { name: "All" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    for (const cat of categories) {
      expect(within(categoryGroup).getByRole("button", { name: cat })).toBeInTheDocument();
    }

    // Filter by category
    const reviewChip = within(categoryGroup).getByRole("button", {
      name: "Review & Quality",
    });
    await user.click(reviewChip);
    expect(reviewChip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "category=review-quality"
    );

    const reviewSkills = catalog.skills.filter((s) => s.category === "Review & Quality");
    expect(
      screen.getByText(
        new RegExp(`Showing ${reviewSkills.length} of ${catalog.totals.skillCount} skills`, "i")
      )
    ).toBeInTheDocument();
    expect(document.getElementById("code-review")).not.toBeNull();
    expect(document.getElementById("tdd")).toBeNull();

    // Reset category to All and filter by Direct / Orchestrator
    await user.click(within(categoryGroup).getByRole("button", { name: "All" }));
    const subagentSelect = screen.getByLabelText(/Subagent/i);
    await user.selectOptions(subagentSelect, "direct");
    expect(screen.getByTestId("location-probe")).toHaveTextContent("subagent=direct");

    const directSkills = catalog.skills.filter((s) => s.subagents.length === 0);
    expect(directSkills.length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        new RegExp(`Showing ${directSkills.length} of ${catalog.totals.skillCount} skills`, "i")
      )
    ).toBeInTheDocument();
    for (const skill of directSkills) {
      expect(document.getElementById(skill.id)).not.toBeNull();
    }
    expect(document.getElementById("tdd")).toBeNull();

    // Filter further by keyword
    const searchInput = screen.getByRole("searchbox", { name: /Search skills/i });
    await user.type(searchInput, "handoff");
    expect(screen.getByTestId("location-probe")).toHaveTextContent("q=handoff");
    expect(document.getElementById("handoff")).not.toBeNull();
    expect(
      screen.getByText(
        new RegExp(`Showing 1 of ${catalog.totals.skillCount} skills`, "i")
      )
    ).toBeInTheDocument();
  });

  it("shows empty state and resets all filters with one click", async () => {
    const user = userEvent.setup();
    renderCatalog("/catalog?tab=skills&q=definitely-no-matching-skill-xyz&subagent=reviewer");

    expect(screen.getByText(/No skills match/i)).toBeInTheDocument();
    const resetButton = screen.getByRole("button", { name: /Reset Filters/i });
    await user.click(resetButton);

    expect(
      screen.getByText(
        new RegExp(`Showing ${catalog.totals.skillCount} of ${catalog.totals.skillCount} skills`, "i")
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: /Search skills/i })).toHaveValue("");
    expect(screen.getByLabelText(/Subagent/i)).toHaveValue("");
  });

  it("honors URL query parameters and hash fragment deep links for skills and subagents", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    const { unmount } = renderCatalog(
      "/catalog?tab=skills&category=build-debug&subagent=implementer#tdd"
    );

    const tddCard = document.getElementById("tdd");
    expect(tddCard).not.toBeNull();
    expect(tddCard).toHaveAttribute("data-highlighted", "true");
    expect(scrollIntoView).toHaveBeenCalled();
    expect(document.getElementById("diagnosing-bugs")).toBeNull();

    unmount();
    scrollIntoView.mockClear();

    // Hash referencing a subagent without explicit tab opens Subagents tab and highlights card
    renderCatalog("/catalog#researcher");
    const agentsTab = screen.getByRole("tab", { name: /Subagents/i });
    expect(agentsTab).toHaveAttribute("aria-selected", "true");
    const researcherCard = document.getElementById("researcher");
    expect(researcherCard).not.toBeNull();
    expect(researcherCard).toHaveAttribute("data-highlighted", "true");
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it("copies slash command with 2000ms Copied confirmation and Ctrl/Cmd+C fallback hint", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderCatalog("/catalog?q=tdd");
    const tddCard = document.getElementById("tdd")!;
    const copyBtn = within(tddCard).getByRole("button", { name: /Copy \/tdd|\/tdd/i });

    await act(async () => {
      fireEvent.click(copyBtn);
    });

    expect(writeText).toHaveBeenCalledWith("/tdd");
    expect(within(tddCard).getByText(/Copied/i)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(within(tddCard).queryByText(/Copied/i)).not.toBeInTheDocument();

    // Failure path shows Ctrl/Cmd+C fallback hint
    writeText.mockRejectedValueOnce(new Error("Permission denied"));
    await act(async () => {
      fireEvent.click(copyBtn);
    });
    expect(within(tddCard).getByRole("status")).toHaveTextContent(
      /Press Ctrl\/Cmd\+C to copy/i
    );
    expect(within(tddCard).getByRole("button", { name: /Copy \/tdd/i })).toHaveTextContent(
      "Ctrl/Cmd+C"
    );
  });

  it("renders Subagents tab with frameless mascots, permission badges, tool chips, bound skills, and permission matrix", async () => {
    const user = userEvent.setup();
    Element.prototype.scrollIntoView = vi.fn();

    renderCatalog("/catalog?tab=agents");

    for (const agent of catalog.subagents) {
      const card = document.getElementById(agent.id);
      expect(card).not.toBeNull();
      const cardScope = within(card!);

      // Mascot image inside link to /agents/:id
      const mascotImg = cardScope.getByAltText(new RegExp(`${agent.name} mascot`, "i"));
      expect(mascotImg).toHaveAttribute(
        "src",
        expect.stringContaining(agent.mascotAsset)
      );
      expect(mascotImg.closest("a")).toHaveAttribute("href", `/agents/${agent.id}`);

      // Explicit permission badge
      const expectedBadge = agent.reportOnlyWriter
        ? "Write-capable · Report-only"
        : agent.permissionTier === "read-only"
          ? "Read-only"
          : "Write-capable";
      expect(cardScope.getByText(expectedBadge)).toBeInTheDocument();

      // Declared tool chips
      for (const tool of agent.tools) {
        expect(cardScope.getByText(tool)).toBeInTheDocument();
      }
    }

    // Tool-permission matrix across all 6 subagents
    const matrix = screen.getByRole("table", { name: /Tool permission matrix/i });
    const rows = within(matrix).getAllByRole("row");
    // 1 header row + subagentCount data rows
    expect(rows).toHaveLength(1 + catalog.subagents.length);
    for (const agent of catalog.subagents) {
      expect(within(matrix).getByRole("link", { name: agent.name })).toHaveAttribute(
        "href",
        `/agents/${agent.id}`
      );
    }

    // Clicking a bound Skill chip navigates to ?tab=skills#<skillId> and highlights it
    const architectCard = document.getElementById("architect")!;
    const specSkillChip = within(architectCard).getByRole("link", { name: /\/to-spec/i });
    expect(specSkillChip).toHaveAttribute("href", "/catalog?tab=skills#to-spec");
    await user.click(specSkillChip);

    expect(screen.getByRole("tab", { name: /Skills/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(document.getElementById("to-spec")).toHaveAttribute("data-highlighted", "true");
  });
});
