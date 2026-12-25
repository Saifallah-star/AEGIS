import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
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

function dispatchPointer(
  target: Element,
  type: "pointerdown" | "pointermove" | "pointerup",
  init: { clientX?: number; clientY?: number; button?: number; pointerId?: number }
) {
  const ev = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    button: init.button ?? 0,
  });
  Object.defineProperty(ev, "pointerId", { value: init.pointerId ?? 1 });
  Object.defineProperty(ev, "pointerType", { value: "mouse" });
  fireEvent(target, ev);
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
    expect(within(row).getAllByText(/smaller/i).length).toBeGreaterThanOrEqual(1);
    expect(within(row).getByText(/Loading Strategy/i)).toBeInTheDocument();
    expect(within(row).getByText(/Token Cost at Session Start/i)).toBeInTheDocument();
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

  it("renders interactive right-edge wave ruler and all 6 white checkpoint words", () => {
    renderRoute("/");

    const slider = screen.getByRole("slider", { name: "Page position" });
    expect(slider).toHaveAttribute("aria-valuemin", "0");
    expect(slider).toHaveAttribute("aria-valuemax", "100");

    const nav = screen.getByRole("navigation", { name: "Sections" });
    const expectedLabels = [
      "AEGIS",
      "Performance",
      "Workflows",
      "Catalog",
      "Guide",
      "Install",
    ];
    for (const label of expectedLabels) {
      const btn = within(nav).getByRole("button", { name: new RegExp(`\\d+\\s+${label}$`, "i") });
      expect(btn).toHaveTextContent(new RegExp(`^${label}$`));
    }

    // Hovering near the middle of the ruler magnifies nearby ticks in a Gaussian wave
    dispatchPointer(slider, "pointermove", { clientY: 384 });
    const centerTick = slider.querySelector('[data-tick-index="50"]');
    const farTick = slider.querySelector('[data-tick-index="0"]');
    expect(Number(centerTick?.getAttribute("data-influence"))).toBeGreaterThan(0.8);
    expect(Number(farTick?.getAttribute("data-influence"))).toBeLessThan(0.1);
  });

  it("uses the kinetic ruler word as the sole large desktop section title with scrim", () => {
    renderRoute("/");

    const nav = screen.getByRole("navigation", { name: "Sections" });
    const agentsBtn = within(nav).getByRole("button", { name: /01\s+AEGIS$/i });
    expect(agentsBtn).toHaveAttribute("data-kinetic-stage", "active");

    const charSpan = agentsBtn.querySelector("span");
    expect(charSpan).not.toBeNull();
    expect(charSpan?.className).toContain("font-display");
    expect(charSpan?.className).toContain("text-[42px]");

    for (const label of ["Performance", "Workflows", "Catalog", "Guide", "Install"]) {
      const btn = within(nav).getByRole("button", { name: new RegExp(`\\d+\\s+${label}$`, "i") });
      expect(btn).toHaveAttribute("data-kinetic-stage", "queued");
    }

    expect(screen.getByTestId("ruler-title-scrim")).toBeInTheDocument();

    const perfEyebrow = screen.getByText(
      (_, el) => el?.tagName === "P" && el.textContent === "02/Performance"
    );
    expect(perfEyebrow.closest(".sticky")?.className).toContain("lg:hidden");
  });

  it("renders deep-space backdrop with aria-hidden behind roaming mascots", () => {
    renderRoute("/");

    const backdrop = screen.getByTestId("space-backdrop");
    expect(backdrop).toBeInTheDocument();
    expect(backdrop).toHaveAttribute("aria-hidden", "true");
  });

  it("supports dragging a roaming mascot without navigating while short click navigates", async () => {
    renderRoute("/");

    const arena = screen.getByTestId("roaming-mascot-arena");
    const orbitTracks = screen.getByTestId("solar-orbit-tracks");
    expect(orbitTracks.querySelectorAll("[data-orbit-ring]")).toHaveLength(6);
    expect(orbitTracks.querySelectorAll("[data-orbit-trail]")).toHaveLength(6);

    const mascot = arena.querySelector('[data-roam-id="architect"]') as HTMLElement;
    expect(mascot).not.toBeNull();

    const initialTransform = mascot.style.transform;
    dispatchPointer(mascot, "pointerdown", { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
    dispatchPointer(mascot, "pointermove", { pointerId: 1, clientX: 180, clientY: 160 });
    dispatchPointer(mascot, "pointerup", { pointerId: 1, clientX: 180, clientY: 160 });

    expect(mascot.style.transform).not.toBe(initialTransform);

    // Click immediately following a >=6px drag must be suppressed (stay on /)
    fireEvent.click(mascot);
    expect(screen.getByAltText("AEGIS main emblem")).toBeInTheDocument();
  });

  it("renders all 6 unified scroll-through sections on /", () => {
    renderRoute("/");

    for (const id of ["agents", "performance", "workflows", "catalog", "guide", "install"]) {
      expect(document.getElementById(id)).not.toBeNull();
    }

    expect(
      screen.getByRole("heading", { name: /Adaptive Workflow Lanes/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /Skills & Subagents Catalog/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Guide$/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Install AEGIS/i })).toBeInTheDocument();

    const hero = document.getElementById("agents");
    const heroText = hero?.textContent ?? "";
    expect(heroText).not.toMatch(/\b(orbit|planets|magnify|reposition)\b/i);
  });

  it("renders all 5 section titles in PageRulerRail on /agents/architect", () => {
    renderRoute("/agents/architect");

    const nav = screen.getByRole("navigation", { name: "Sections" });
    for (const label of ["architect", "Permissions", "Skills", "Workflows", "Roster"]) {
      expect(
        within(nav).getByRole("button", { name: new RegExp(`\\d+\\s+${label}$`, "i") })
      ).toBeInTheDocument();
    }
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
