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

describe("BeginnerGuidePage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("01 / Mental Model", () => {
    it("contrasts Skill, Subagent, and Adaptive Workflow Lane in plain English", () => {
      renderGuide();

      const section = screen.getByRole("region", { name: /mental model/i });
      expect(within(section).getByText("Skill")).toBeInTheDocument();
      expect(within(section).getByText(/The Playbook/i)).toBeInTheDocument();

      expect(within(section).getByText("Subagent")).toBeInTheDocument();
      expect(within(section).getByText(/The Specialist/i)).toBeInTheDocument();

      expect(within(section).getByText("Adaptive Workflow Lane")).toBeInTheDocument();
      expect(within(section).getByText(/The Route/i)).toBeInTheDocument();

      expect(within(section).getByText(/Progressive Disclosure Index/i)).toBeInTheDocument();
      expect(within(section).getAllByText(/Smart Zone/i).length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("02 / Walkthroughs", () => {
    it("renders both end-to-end walkthrough timelines with slash commands and expected outcomes", () => {
      renderGuide();

      const section = screen.getByRole("region", { name: /walkthroughs/i });

      // Walkthrough 1: Small Bug Fix (Fast Lane)
      const bugWalkthrough = within(section).getByTestId("walkthrough-fast-lane");
      expect(within(bugWalkthrough).getByText(/Small Bug Fix/i)).toBeInTheDocument();
      expect(within(bugWalkthrough).getByText("Fast Lane")).toBeInTheDocument();
      expect(within(bugWalkthrough).getByText("/diagnosing-bugs")).toBeInTheDocument();
      expect(within(bugWalkthrough).getByText("/code-review")).toBeInTheDocument();
      expect(within(bugWalkthrough).getByText("/pr")).toBeInTheDocument();
      expect(within(bugWalkthrough).getAllByText(/Expected outcome/i).length).toBeGreaterThanOrEqual(3);
      expect(
        within(bugWalkthrough).getByRole("link", { name: /View Fast Lane/i })
      ).toHaveAttribute("href", "/workflows?lane=fast-lane");

      // Walkthrough 2: Scoped Feature (Standard Lane)
      const featureWalkthrough = within(section).getByTestId("walkthrough-standard-lane");
      expect(within(featureWalkthrough).getByText(/Scoped Feature/i)).toBeInTheDocument();
      expect(within(featureWalkthrough).getByText("Standard Lane")).toBeInTheDocument();
      expect(within(featureWalkthrough).getByText("/grill-with-docs")).toBeInTheDocument();
      expect(within(featureWalkthrough).getByText("/to-spec")).toBeInTheDocument();
      expect(within(featureWalkthrough).getByText("/spec-review")).toBeInTheDocument();
      expect(within(featureWalkthrough).getAllByText(/Goldfish Gate/i).length).toBeGreaterThanOrEqual(1);
      expect(within(featureWalkthrough).getByText("/implement")).toBeInTheDocument();
      expect(within(featureWalkthrough).getByText("/code-review")).toBeInTheDocument();
      expect(within(featureWalkthrough).getByText("/pr")).toBeInTheDocument();
      expect(
        within(featureWalkthrough).getByRole("link", { name: /View Standard Lane/i })
      ).toHaveAttribute("href", "/workflows?lane=standard-lane");
    });

    it("copies a walkthrough step prompt and shows Copied confirmation", async () => {
      const user = userEvent.setup();
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });

      renderGuide();

      const bugWalkthrough = screen.getByTestId("walkthrough-fast-lane");
      const copyButtons = within(bugWalkthrough).getAllByRole("button", {
        name: /Copy/i,
      });
      await user.click(copyButtons[0]);

      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText.mock.calls[0][0]).toContain("/diagnosing-bugs");
      expect(await within(bugWalkthrough).findByText(/Copied/i)).toBeInTheDocument();
    });
  });

  describe("03 / Lane & Prompt Picker", () => {
    const cases: Array<{
      scope: "Small" | "Medium" | "Large";
      clarity: "Clear" | "Ambiguous";
      risk: "Low" | "High";
      expectedLaneName: "Fast Lane" | "Standard Lane" | "Full AEGIS Lane";
      expectedLaneId: "fast-lane" | "standard-lane" | "full-aegis-lane";
      expectedCommand: string;
    }> = [
      {
        scope: "Small",
        clarity: "Clear",
        risk: "Low",
        expectedLaneName: "Fast Lane",
        expectedLaneId: "fast-lane",
        expectedCommand: "/diagnosing-bugs",
      },
      {
        scope: "Small",
        clarity: "Clear",
        risk: "High",
        expectedLaneName: "Standard Lane",
        expectedLaneId: "standard-lane",
        expectedCommand: "/spec-review",
      },
      {
        scope: "Small",
        clarity: "Ambiguous",
        risk: "Low",
        expectedLaneName: "Standard Lane",
        expectedLaneId: "standard-lane",
        expectedCommand: "/grill-with-docs",
      },
      {
        scope: "Small",
        clarity: "Ambiguous",
        risk: "High",
        expectedLaneName: "Standard Lane",
        expectedLaneId: "standard-lane",
        expectedCommand: "/grill-with-docs",
      },
      {
        scope: "Medium",
        clarity: "Clear",
        risk: "Low",
        expectedLaneName: "Standard Lane",
        expectedLaneId: "standard-lane",
        expectedCommand: "/implement",
      },
      {
        scope: "Medium",
        clarity: "Clear",
        risk: "High",
        expectedLaneName: "Full AEGIS Lane",
        expectedLaneId: "full-aegis-lane",
        expectedCommand: "/to-tickets",
      },
      {
        scope: "Medium",
        clarity: "Ambiguous",
        risk: "Low",
        expectedLaneName: "Standard Lane",
        expectedLaneId: "standard-lane",
        expectedCommand: "/grill-with-docs",
      },
      {
        scope: "Medium",
        clarity: "Ambiguous",
        risk: "High",
        expectedLaneName: "Full AEGIS Lane",
        expectedLaneId: "full-aegis-lane",
        expectedCommand: "/implement-spec",
      },
      {
        scope: "Large",
        clarity: "Clear",
        risk: "Low",
        expectedLaneName: "Full AEGIS Lane",
        expectedLaneId: "full-aegis-lane",
        expectedCommand: "/wayfinder",
      },
      {
        scope: "Large",
        clarity: "Clear",
        risk: "High",
        expectedLaneName: "Full AEGIS Lane",
        expectedLaneId: "full-aegis-lane",
        expectedCommand: "/drift-audit",
      },
      {
        scope: "Large",
        clarity: "Ambiguous",
        risk: "Low",
        expectedLaneName: "Full AEGIS Lane",
        expectedLaneId: "full-aegis-lane",
        expectedCommand: "/wayfinder",
      },
      {
        scope: "Large",
        clarity: "Ambiguous",
        risk: "High",
        expectedLaneName: "Full AEGIS Lane",
        expectedLaneId: "full-aegis-lane",
        expectedCommand: "/implement-spec",
      },
    ];

    it.each(cases)(
      "maps Scope=$scope + Clarity=$clarity + Risk=$risk to $expectedLaneName",
      async ({
        scope,
        clarity,
        risk,
        expectedLaneName,
        expectedLaneId,
        expectedCommand,
      }) => {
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
        expect(within(result).getByTestId("picker-prompt").textContent).toContain(expectedCommand);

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

      const result = screen.getByTestId("picker-recommendation");
      const copyBtn = within(result).getByRole("button", { name: /Copy starter prompt/i });
      await user.click(copyBtn);

      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText.mock.calls[0][0]).toContain("/diagnosing-bugs");
      expect(await within(result).findByText(/Copied/i)).toBeInTheDocument();
    });

    it("shows Press Ctrl/Cmd+C to copy fallback hint when clipboard write fails", async () => {
      const user = userEvent.setup();
      const writeText = vi.fn().mockRejectedValue(new Error("Clipboard denied"));
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });

      renderGuide();

      const result = screen.getByTestId("picker-recommendation");
      const copyBtn = within(result).getByRole("button", { name: /Copy starter prompt/i });
      await user.click(copyBtn);

      expect(writeText).toHaveBeenCalledTimes(1);
      expect(
        await within(result).findByText(/Press Ctrl\/Cmd\+C to copy/i)
      ).toBeInTheDocument();
    });

    it("renders accessible section navigation matching the three guide sections", () => {
      renderGuide();
      expect(screen.getByRole("navigation", { name: "Sections" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /01\s+Mental Model/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /02\s+Walkthroughs/i })).toBeInTheDocument();
      expect(screen.getByText(/Lane Picker/i)).toBeInTheDocument();
    });
  });
});
