import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { BeginnerGuidePage } from "../pages/BeginnerGuidePage";

function renderGuide() {
  return render(
    <MemoryRouter initialEntries={["/guide"]}>
      <BeginnerGuidePage />
    </MemoryRouter>
  );
}

describe("BeginnerGuidePage (Obsidian Graph + Lane Picker)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("02 / Recommended-Lane Obsidian Graph", () => {
    it("renders unified Picker/Recommendation card → Obsidian graph → Prompt in order with illustrative labels", () => {
      renderGuide();

      const picker = screen.getByRole("region", { name: /lane & prompt picker/i });
      const rec = within(picker).getByTestId("picker-recommendation");
      const graph = screen.getByTestId("obsidian-guide-graph");
      const promptCard = screen.getByTestId("picker-prompt-card");

      expect(within(picker).getByText(/Scope of the project or feature/i)).toBeInTheDocument();
      expect(
        within(picker).getByText(/Clarity of the feature in your head or documentation/i)
      ).toBeInTheDocument();
      expect(within(picker).getByText(/Risk of implementing this feature/i)).toBeInTheDocument();

      expect(
        rec.compareDocumentPosition(graph) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(
        graph.compareDocumentPosition(promptCard) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();

      expect(graph.querySelector('[data-node-id="fast-diag"]')).not.toBeNull();
      expect(graph.querySelector('[data-node-id="full-drift"]')).toBeNull();
      expect(graph.querySelector('[data-node-id="std-impl"]')).toBeNull();
    });

    it("renders core concept nodes, workflow step nodes, and connecting SVG edges when switched to All", async () => {
      const user = userEvent.setup();
      renderGuide();

      const filterGroup = screen.getByRole("group", { name: /Filter guide graph/i });
      await user.click(within(filterGroup).getByRole("button", { name: "All" }));

      const graph = screen.getByTestId("obsidian-guide-graph");
      expect(graph).toBeInTheDocument();

      // Core concept nodes
      for (const id of ["aegis", "skill", "subagent", "lanes", "index", "gate"]) {
        expect(graph.querySelector(`[data-node-id="${id}"]`)).not.toBeNull();
      }
      // Guided workflow nodes
      for (const id of [
        "fast-diag",
        "fast-review",
        "fast-pr",
        "std-grill",
        "std-spec",
        "std-gate",
        "std-impl",
        "std-pr",
        "full-wayfinder",
        "full-tickets",
        "full-impl",
        "full-drift",
      ]) {
        expect(graph.querySelector(`[data-node-id="${id}"]`)).not.toBeNull();
      }

      // Edges exist
      expect(graph.querySelectorAll("[data-edge-id]").length).toBeGreaterThanOrEqual(18);
    });

    it("updates the single docked inspector when clicking concept nodes", async () => {
      const user = userEvent.setup();
      renderGuide();

      const filterGroup = screen.getByRole("group", { name: /Filter guide graph/i });
      await user.click(within(filterGroup).getByRole("button", { name: "All" }));

      const graph = screen.getByTestId("obsidian-guide-graph");
      const inspector = screen.getByTestId("guide-node-inspector");

      await user.click(graph.querySelector('[data-node-id="skill"]')!);
      expect(within(inspector).getByRole("heading", { name: /Skill · The Playbook/i })).toBeInTheDocument();
      expect(within(inspector).getByText(/laminated checklist/i)).toBeInTheDocument();

      await user.click(graph.querySelector('[data-node-id="subagent"]')!);
      expect(within(inspector).getByRole("heading", { name: /Subagent · The Specialist/i })).toBeInTheDocument();
      expect(within(inspector).getByText(/clean desk/i)).toBeInTheDocument();

      await user.click(graph.querySelector('[data-node-id="index"]')!);
      expect(within(inspector).getByRole("heading", { name: /Progressive Disclosure Index/i })).toBeInTheDocument();

      await user.click(graph.querySelector('[data-node-id="gate"]')!);
      expect(within(inspector).getByRole("heading", { name: /Smart Zone & Goldfish Gate/i })).toBeInTheDocument();
    });

    it("shows prompts, outcomes, Goldfish Gate badges, copy confirmation, and traverses Next Step edges", async () => {
      const user = userEvent.setup();
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });

      renderGuide();
      const graph = screen.getByTestId("obsidian-guide-graph");
      const inspector = screen.getByTestId("guide-node-inspector");

      await user.click(graph.querySelector('[data-node-id="fast-diag"]')!);
      expect(within(inspector).getByRole("heading", { name: /Small Bug · Isolate Root Cause/i })).toBeInTheDocument();
      expect(within(inspector).getByText(/Expected outcome/i)).toBeInTheDocument();

      await user.click(within(inspector).getByRole("button", { name: /Copy prompt/i }));
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText.mock.calls[0][0]).toContain("/diagnosing-bugs");
      expect(await within(inspector).findByText(/Copied/i)).toBeInTheDocument();

      // Traverse outgoing edge directly inside inspector
      await user.click(within(inspector).getByRole("button", { name: /\/code-review/i }));
      expect(within(inspector).getByRole("heading", { name: /Two-Axis Code Review/i })).toBeInTheDocument();
      expect(within(inspector).getByText(/Goldfish Gate/i)).toBeInTheDocument();
    });

    it("removes non-matching lanes when filtered and restores all nodes on All", async () => {
      const user = userEvent.setup();
      renderGuide();

      const filterGroup = screen.getByRole("group", { name: /Filter guide graph/i });
      const fastBtn = within(filterGroup).getByRole("button", { name: "Fast Lane" });
      await user.click(fastBtn);
      expect(fastBtn).toHaveAttribute("aria-pressed", "true");

      const graph = screen.getByTestId("obsidian-guide-graph");
      expect(graph.querySelector('[data-node-id="fast-diag"]')).not.toBeNull();
      expect(graph.querySelector('[data-node-id="full-drift"]')).toBeNull();
      expect(graph.querySelector('[data-node-id="std-impl"]')).toBeNull();

      await user.click(within(filterGroup).getByRole("button", { name: "All" }));
      expect(graph.querySelector('[data-node-id="full-drift"]')).not.toBeNull();
      expect(graph.querySelector('[data-node-id="std-impl"]')).not.toBeNull();
    });
  });

  describe("02 / Lane & Prompt Picker", () => {
    const cases: Array<{
      scope: "Small" | "Medium" | "Large";
      clarity: "Clear" | "Ambiguous";
      risk: "Low" | "High";
      expectedLaneName: "Fast Lane" | "Standard Lane" | "Full AEGIS Lane";
      expectedLaneId: "fast-lane" | "standard-lane" | "full-aegis-lane";
      expectedCommand: string;
    }> = [
      { scope: "Small", clarity: "Clear", risk: "Low", expectedLaneName: "Fast Lane", expectedLaneId: "fast-lane", expectedCommand: "/diagnosing-bugs" },
      { scope: "Small", clarity: "Clear", risk: "High", expectedLaneName: "Standard Lane", expectedLaneId: "standard-lane", expectedCommand: "/spec-review" },
      { scope: "Small", clarity: "Ambiguous", risk: "Low", expectedLaneName: "Standard Lane", expectedLaneId: "standard-lane", expectedCommand: "/grill-with-docs" },
      { scope: "Small", clarity: "Ambiguous", risk: "High", expectedLaneName: "Standard Lane", expectedLaneId: "standard-lane", expectedCommand: "/grill-with-docs" },
      { scope: "Medium", clarity: "Clear", risk: "Low", expectedLaneName: "Standard Lane", expectedLaneId: "standard-lane", expectedCommand: "/implement" },
      { scope: "Medium", clarity: "Clear", risk: "High", expectedLaneName: "Full AEGIS Lane", expectedLaneId: "full-aegis-lane", expectedCommand: "/to-tickets" },
      { scope: "Medium", clarity: "Ambiguous", risk: "Low", expectedLaneName: "Standard Lane", expectedLaneId: "standard-lane", expectedCommand: "/grill-with-docs" },
      { scope: "Medium", clarity: "Ambiguous", risk: "High", expectedLaneName: "Full AEGIS Lane", expectedLaneId: "full-aegis-lane", expectedCommand: "/implement-spec" },
      { scope: "Large", clarity: "Clear", risk: "Low", expectedLaneName: "Full AEGIS Lane", expectedLaneId: "full-aegis-lane", expectedCommand: "/wayfinder" },
      { scope: "Large", clarity: "Clear", risk: "High", expectedLaneName: "Full AEGIS Lane", expectedLaneId: "full-aegis-lane", expectedCommand: "/drift-audit" },
      { scope: "Large", clarity: "Ambiguous", risk: "Low", expectedLaneName: "Full AEGIS Lane", expectedLaneId: "full-aegis-lane", expectedCommand: "/wayfinder" },
      { scope: "Large", clarity: "Ambiguous", risk: "High", expectedLaneName: "Full AEGIS Lane", expectedLaneId: "full-aegis-lane", expectedCommand: "/implement-spec" },
    ];

    it.each(cases)(
      "maps Scope=$scope + Clarity=$clarity + Risk=$risk to $expectedLaneName",
      async ({ scope, clarity, risk, expectedLaneName, expectedLaneId, expectedCommand }) => {
        const user = userEvent.setup();
        renderGuide();

        const picker = screen.getByRole("region", { name: /lane & prompt picker/i });
        const scopeGroup = within(picker).getByRole("group", { name: /scope/i });
        const clarityGroup = within(picker).getByRole("group", { name: /clarity/i });
        const riskGroup = within(picker).getByRole("group", { name: /risk/i });

        await user.click(within(scopeGroup).getByRole("radio", { name: new RegExp(`^${scope}\\b`, "i") }));
        await user.click(within(clarityGroup).getByRole("radio", { name: new RegExp(`^${clarity}\\b`, "i") }));
        await user.click(within(riskGroup).getByRole("radio", { name: new RegExp(`^${risk}\\b`, "i") }));

        const result = within(picker).getByTestId("picker-recommendation");
        expect(within(result).getByRole("heading", { name: expectedLaneName })).toBeInTheDocument();
        expect(within(result).getByTestId("picker-rationale").textContent?.trim().length).toBeGreaterThan(20);
        expect(screen.getByTestId("picker-prompt").textContent).toContain(expectedCommand);

        const laneLink = within(result).getByRole("link", {
          name: new RegExp(`Open ${expectedLaneName}`, "i"),
        });
        expect(laneLink).toHaveAttribute("href", `/workflows?lane=${expectedLaneId}`);
      }
    );

    it("shows Copied feedback when copying the generated starter prompt", async () => {
      const user = userEvent.setup();
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });

      renderGuide();
      const promptCard = screen.getByTestId("picker-prompt-card");
      await user.click(within(promptCard).getByRole("button", { name: /Copy starter prompt/i }));

      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText.mock.calls[0][0]).toContain("/diagnosing-bugs");
      expect(await within(promptCard).findByText(/Copied/i)).toBeInTheDocument();
    });

    it("shows Press Ctrl/Cmd+C to copy fallback hint when clipboard write fails", async () => {
      const user = userEvent.setup();
      const writeText = vi.fn().mockRejectedValue(new Error("Clipboard denied"));
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });

      renderGuide();
      const promptCard = screen.getByTestId("picker-prompt-card");
      await user.click(within(promptCard).getByRole("button", { name: /Copy starter prompt/i }));

      expect(writeText).toHaveBeenCalledTimes(1);
      expect(await within(promptCard).findByText(/Press Ctrl\/Cmd\+C to copy/i)).toBeInTheDocument();
    });

    it("renders accessible section navigation matching the two guide sections", () => {
      renderGuide();
      expect(screen.getByRole("navigation", { name: "Sections" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /01\s+Lane Picker/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /02\s+Lane Map/i })).toBeInTheDocument();
    });
  });
});
