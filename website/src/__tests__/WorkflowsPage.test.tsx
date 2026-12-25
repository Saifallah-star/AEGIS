import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "../App";
import { lanes } from "../lib/catalog";

interface RawLane {
  scope?: string;
  scopeCriteria?: string;
}

function getLaneScope(lane: (typeof lanes)[number]): string {
  const raw = lane as typeof lane & RawLane;
  return raw.scope ?? raw.scopeCriteria ?? "";
}

function renderWorkflows(initialEntry = "/workflows") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
    </MemoryRouter>
  );
}

describe("Workflows & Adaptive Workflow Lanes Page (#18)", () => {
  const fastLane = lanes.find((l) => l.id === "fast-lane")!;
  const standardLane = lanes.find((l) => l.id === "standard-lane")!;
  const fullLane = lanes.find((l) => l.id === "full-aegis-lane")!;

  it("renders numbered sections 01 / Lanes and 02 / Pipeline with ruler nav", () => {
    renderWorkflows();

    expect(
      screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "01/Lanes")
    ).toBeInTheDocument();
    expect(
      screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "02/Pipeline")
    ).toBeInTheDocument();
    expect(
      screen.queryByText((_, el) => el?.tagName === "P" && el.textContent === "03/Smart Zone")
    ).not.toBeInTheDocument();

    const rulerNav = screen.getByRole("navigation", { name: "Sections" });
    expect(within(rulerNav).getByRole("button", { name: /01\s+Lanes/i })).toBeInTheDocument();
    expect(within(rulerNav).getByRole("button", { name: /02\s+Pipeline/i })).toBeInTheDocument();
  });

  it("defaults to Standard Lane and displays scope criteria, typical effort, when to use, and when to avoid", () => {
    renderWorkflows("/workflows");

    const tablist = screen.getByRole("tablist", { name: /Adaptive Workflow Lanes/i });
    const standardTab = within(tablist).getByRole("tab", { name: /Standard Lane/i });
    expect(standardTab).toHaveAttribute("aria-selected", "true");

    const fastTab = within(tablist).getByRole("tab", { name: /Fast Lane/i });
    const fullTab = within(tablist).getByRole("tab", { name: /Full AEGIS Lane/i });
    expect(fastTab).toHaveAttribute("aria-selected", "false");
    expect(fullTab).toHaveAttribute("aria-selected", "false");

    const details = screen.getByTestId("lane-overview");
    expect(within(details).getByText(getLaneScope(standardLane))).toBeInTheDocument();
    expect(within(details).getByText(standardLane.typicalEffort)).toBeInTheDocument();
    expect(within(details).getByText(standardLane.whenToUse)).toBeInTheDocument();
    expect(within(details).getByText(standardLane.whenToAvoid)).toBeInTheDocument();
  });

  it("honors ?lane=fast-lane query parameter", () => {
    renderWorkflows("/workflows?lane=fast-lane");

    expect(
      screen.getByRole("tab", { name: /Fast Lane/i })
    ).toHaveAttribute("aria-selected", "true");
    expect(
      within(screen.getByTestId("lane-overview")).getByText(getLaneScope(fastLane))
    ).toBeInTheDocument();
  });

  it("honors ?lane=full-aegis-lane query parameter", () => {
    renderWorkflows("/workflows?lane=full-aegis-lane");

    expect(
      screen.getByRole("tab", { name: /Full AEGIS Lane/i })
    ).toHaveAttribute("aria-selected", "true");
    expect(
      within(screen.getByTestId("lane-overview")).getByText(getLaneScope(fullLane))
    ).toBeInTheDocument();
  });

  it("falls back to Standard Lane for unknown ?lane= query parameter", () => {
    renderWorkflows("/workflows?lane=unknown-lane");

    expect(
      screen.getByRole("tab", { name: /Standard Lane/i })
    ).toHaveAttribute("aria-selected", "true");
  });

  it("switches lanes and updates lane metadata and ordered pipeline stages", async () => {
    const user = userEvent.setup();
    renderWorkflows("/workflows");

    await user.click(screen.getByRole("tab", { name: /Fast Lane/i }));
    expect(
      screen.getByRole("tab", { name: /Fast Lane/i })
    ).toHaveAttribute("aria-selected", "true");

    const pipeline = screen.getByTestId("pipeline-diagram");
    const fastButtons = within(pipeline).getAllByRole("button");
    expect(fastButtons).toHaveLength(fastLane.stages.length);
    fastLane.stages.forEach((stage) => {
      expect(within(pipeline).getByText(stage.title)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("tab", { name: /Full AEGIS Lane/i }));
    expect(
      within(screen.getByTestId("lane-overview")).getByText(getLaneScope(fullLane))
    ).toBeInTheDocument();
    const fullButtons = within(pipeline).getAllByRole("button");
    expect(fullButtons).toHaveLength(fullLane.stages.length);
    expect(fullButtons[0]).toHaveAttribute("aria-pressed", "true");
  });

  it("highlights Goldfish Gate stages and supports selecting stages via click and keyboard", async () => {
    const user = userEvent.setup();
    renderWorkflows("/workflows?lane=standard-lane");

    const pipeline = screen.getByTestId("pipeline-diagram");
    const stageButtons = within(pipeline).getAllByRole("button");
    expect(stageButtons[0]).toHaveAttribute("aria-pressed", "true");

    const goldfishStages = standardLane.stages.filter((s) => s.goldfishGate);
    expect(goldfishStages.length).toBeGreaterThan(0);

    goldfishStages.forEach((stage) => {
      const btn = within(pipeline).getByRole("button", {
        name: new RegExp(stage.title, "i"),
      });
      expect(btn).toHaveAttribute("data-goldfish-gate", "true");
      expect(within(btn).getByText(/Goldfish Gate/i)).toBeInTheDocument();
    });

    // Non-gate stage selected initially: Goldfish Gate callout is not displayed
    expect(screen.queryByTestId("goldfish-gate-callout")).not.toBeInTheDocument();

    // Select a Goldfish Gate stage using keyboard (focus + Enter)
    const specGate = goldfishStages[0];
    const specGateBtn = within(pipeline).getByRole("button", {
      name: new RegExp(specGate.title, "i"),
    });
    specGateBtn.focus();
    await user.keyboard("{Enter}");

    expect(specGateBtn).toHaveAttribute("aria-pressed", "true");
    expect(stageButtons[0]).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("stage-detail-panel")).not.toBeInTheDocument();
  });

  it("renders simplified stage cards with direct deep links to /agents/:id and /catalog?tab=skills#:skillId", async () => {
    const user = userEvent.setup();
    renderWorkflows("/workflows?lane=standard-lane");

    const targetStage = standardLane.stages.find((s) => s.id === "code-review")!;
    const pipeline = screen.getByTestId("pipeline-diagram");
    const targetBtn = within(pipeline).getByRole("button", {
      name: new RegExp(targetStage.title, "i"),
    });

    await user.click(targetBtn);
    expect(targetBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("stage-detail-panel")).not.toBeInTheDocument();

    const targetCard = targetBtn.closest('[role="group"]') as HTMLElement;
    expect(within(targetCard).getByText(targetStage.title)).toBeInTheDocument();
    expect(within(targetCard).getByText(targetStage.purpose)).toBeInTheDocument();

    // Subagent deep link directly on the card
    const agentLink = within(targetCard).getByRole("link", {
      name: new RegExp(targetStage.assignedSubagent!, "i"),
    });
    expect(agentLink).toHaveAttribute("href", `/agents/${targetStage.assignedSubagent}`);

    // Skill deep links directly on the card
    targetStage.skills.forEach((skillId) => {
      const skillLink = within(targetCard).getByRole("link", {
        name: new RegExp(skillId, "i"),
      });
      expect(skillLink).toHaveAttribute("href", `/catalog?tab=skills#${skillId}`);
    });

    // Clicking the assigned subagent link navigates cleanly to Subagent Detail page
    await user.click(agentLink);
    expect(
      await screen.findByRole("heading", { name: targetStage.assignedSubagent! })
    ).toBeInTheDocument();
  });

  it("supports Space key selection on pipeline stages", async () => {
    const user = userEvent.setup();
    renderWorkflows("/workflows?lane=fast-lane");

    const secondStage = fastLane.stages[1];
    const pipeline = screen.getByTestId("pipeline-diagram");
    const secondBtn = within(pipeline).getByRole("button", {
      name: new RegExp(secondStage.title, "i"),
    });

    secondBtn.focus();
    await user.keyboard(" ");
    expect(secondBtn).toHaveAttribute("aria-pressed", "true");
  });

  it("renders a compact Smart Zone note explaining /compact with whitespace-nowrap link to /#performance", () => {
    renderWorkflows("/workflows");

    const smartZone = screen.getByTestId("smart-zone-section");
    expect(within(smartZone).getByText(/Smart Zone:/i)).toBeInTheDocument();
    expect(within(smartZone).getAllByText(/\/compact/).length).toBeGreaterThan(0);
    expect(within(smartZone).queryByRole("heading")).not.toBeInTheDocument();

    const perfLink = within(smartZone).getByRole("link", {
      name: /performance|charts|smart zone curve/i,
    });
    expect(perfLink).toHaveAttribute("href", "/#performance");
    expect(perfLink.className).toContain("whitespace-nowrap");
  });

  it("renders pipeline stages in a serpentine layout with LTR, turn, and RTL arrows", async () => {
    const user = userEvent.setup();
    renderWorkflows("/workflows?lane=standard-lane");

    const diagram = screen.getByTestId("pipeline-diagram");
    expect(diagram).toHaveAttribute("data-flow-layout", "serpentine");
    expect(diagram.parentElement?.className).not.toContain("overflow-x-auto");

    const arrows = screen.getByTestId("pipeline-arrows");
    const stdPaths = Array.from(arrows.querySelectorAll("path[data-flow-arrow]"));
    expect(stdPaths).toHaveLength(standardLane.stages.length - 1);

    const stdDirs = stdPaths.map((p) => p.getAttribute("data-flow-direction"));
    expect(stdDirs).toEqual(["ltr", "ltr", "turn", "rtl", "rtl"]);

    await user.click(screen.getByRole("tab", { name: /Full AEGIS Lane/i }));
    const fullArrows = screen.getByTestId("pipeline-arrows");
    const fullPaths = Array.from(fullArrows.querySelectorAll("path[data-flow-arrow]"));
    expect(fullPaths).toHaveLength(fullLane.stages.length - 1);

    const fullTurns = fullPaths.filter(
      (p) => p.getAttribute("data-flow-direction") === "turn"
    );
    expect(fullTurns).toHaveLength(2);
    expect(screen.queryByText(/Nudge cards gently/i)).not.toBeInTheDocument();
  });
});
