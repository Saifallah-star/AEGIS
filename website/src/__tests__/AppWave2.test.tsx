import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "../App";
import { catalog, lanes } from "../lib/catalog";

function renderRoute(initialEntry = "/") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
    </MemoryRouter>
  );
}

describe("Wave 2: App Shell, Overview, Floating Mascots, Ruler & Subagent Detail", () => {
  it("renders build-time synced totals and main AEGIS logo on Overview", () => {
    renderRoute("/");

    const logo = screen.getByAltText("AEGIS main emblem");
    expect(logo).toHaveAttribute("src", expect.stringContaining("AEGIS.png"));

    const summary = screen.getByLabelText("Repository summary metrics");
    expect(within(summary).getByText(String(catalog.totals.skillCount))).toBeInTheDocument();
    expect(within(summary).getByText(String(catalog.totals.subagentCount))).toBeInTheDocument();
    expect(within(summary).getByText(String(lanes.length))).toBeInTheDocument();
  });

  it("renders all three performance charts in one row with explicit Evidence Labels", () => {
    renderRoute("/");

    const row = screen.getByTestId("performance-charts-row");
    expect(within(row).getByText("Smart Zone vs. Dumb Zone Curve")).toBeInTheDocument();
    expect(
      within(row).getByText("Progressive Disclosure Index Token Budget")
    ).toBeInTheDocument();
    expect(
      within(row).getByText("Single Agent vs. AEGIS Gated Pipeline")
    ).toBeInTheDocument();

    expect(within(row).getAllByText("Conceptual Model")).toHaveLength(2);
    expect(within(row).getAllByText("Measured Repo Metric")).toHaveLength(1);
    expect(within(row).getByText(/smaller/i)).toBeInTheDocument();
  });

  it("shows floating mascot links navigating to dedicated /agents/:agentId pages", async () => {
    const user = userEvent.setup();
    renderRoute("/");

    const architectLinks = screen.getAllByRole("link", {
      name: /Inspect architect subagent/i,
    });
    expect(architectLinks.length).toBeGreaterThan(0);

    await user.hover(architectLinks[0]);
    expect(within(architectLinks[0]).getByText(/architect/i)).toBeInTheDocument();

    await user.click(architectLinks[0]);
    expect(await screen.findByRole("heading", { name: "architect" })).toBeInTheDocument();
    expect(screen.getByText(/Permissions & Tools/i)).toBeInTheDocument();
    expect(screen.getByText(/Bound Skills/i)).toBeInTheDocument();
  });

  it("renders interactive right-edge scroll-ruler slider and section jump nav", () => {
    renderRoute("/");

    const slider = screen.getByRole("slider", { name: "Page position" });
    expect(slider).toHaveAttribute("aria-valuemin", "0");
    expect(slider).toHaveAttribute("aria-valuemax", "100");
    expect(screen.getByRole("navigation", { name: "Sections" })).toBeInTheDocument();
  });

  it("supports copying bound skill slash commands on Subagent Detail page", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderRoute("/agents/architect");

    const copyButtons = screen.getAllByRole("button", { name: /Copy/i });
    await user.click(copyButtons[0]);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Copied/i)).toBeInTheDocument();
  });

  it("displays read-only badge accurately on researcher detail page", () => {
    renderRoute("/agents/researcher");
    expect(screen.getByRole("heading", { name: "researcher" })).toBeInTheDocument();
    expect(screen.getByText("Read-only")).toBeInTheDocument();
  });

  it("renders a not-found state for unknown /agents/:agentId instead of falling back silently", () => {
    renderRoute("/agents/nonexistent-agent");
    expect(
      screen.getByRole("heading", { name: /Unknown subagent: nonexistent-agent/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View Subagent Roster/i })).toHaveAttribute(
      "href",
      "/catalog?tab=agents"
    );
  });
});
