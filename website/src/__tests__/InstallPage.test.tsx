import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "../App";

function renderInstall(initialEntry = "/install") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
    </MemoryRouter>
  );
}

const FORBIDDEN_STRINGS = ["aegis-harness", "harness.json", "telegram-bridge"];

describe("InstallPage", () => {
  it("defaults to Global Machine Installation tab and renders prompt before collapsible shell commands", () => {
    renderInstall();

    const tablist = screen.getByRole("tablist", { name: /Installation mode/i });
    const globalTab = within(tablist).getByRole("tab", {
      name: /Global Machine Installation \(Recommended\)/i,
    });
    const localTab = within(tablist).getByRole("tab", {
      name: /Per-Project Installation/i,
    });

    expect(globalTab).toHaveAttribute("aria-selected", "true");
    expect(localTab).toHaveAttribute("aria-selected", "false");

    const promptHeading = screen.getByRole("heading", { name: /Agent Prompt/i });
    const shellToggle = screen.getByRole("button", {
      name: /Manual shell commands/i,
    });
    expect(shellToggle).toHaveAttribute("aria-expanded", "false");

    expect(
      promptHeading.compareDocumentPosition(shellToggle) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    expect(
      screen.getByText(/Install AEGIS globally from https:\/\/github\.com\/Saifallah-star\/AEGIS:/i)
    ).toBeInTheDocument();
  });

  it("switches to Per-Project Installation tab on click and updates panel content", async () => {
    const user = userEvent.setup();
    renderInstall();

    const localTab = screen.getByRole("tab", {
      name: /Per-Project Installation/i,
    });
    await user.click(localTab);

    expect(localTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByText(
        /Install AEGIS locally into this repository from https:\/\/github\.com\/Saifallah-star\/AEGIS:/i
      )
    ).toBeInTheDocument();

    const shellToggle = screen.getByRole("button", {
      name: /Manual shell commands/i,
    });
    expect(shellToggle).toHaveAttribute("aria-expanded", "false");
    await user.click(shellToggle);
    expect(shellToggle).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText(/cp -r "\$TMP_AEGIS\/\.agents\/agents" "\$TMP_AEGIS\/\.agents\/skills" \.agents\//i)
    ).toBeInTheDocument();
  });

  it("honors ?mode=local query parameter on initial load", () => {
    renderInstall("/install?mode=local");

    const globalTab = screen.getByRole("tab", {
      name: /Global Machine Installation \(Recommended\)/i,
    });
    const localTab = screen.getByRole("tab", {
      name: /Per-Project Installation/i,
    });

    expect(globalTab).toHaveAttribute("aria-selected", "false");
    expect(localTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByText(/Install AEGIS locally into this repository from/i)
    ).toBeInTheDocument();
  });

  it("falls back to global mode for unknown ?mode query values", () => {
    renderInstall("/install?mode=invalid");

    const globalTab = screen.getByRole("tab", {
      name: /Global Machine Installation \(Recommended\)/i,
    });
    expect(globalTab).toHaveAttribute("aria-selected", "true");
  });

  it("toggles manual shell commands via aria-expanded on Global tab", async () => {
    const user = userEvent.setup();
    renderInstall("/install?mode=global");

    const toggle = screen.getByRole("button", {
      name: /Manual shell commands/i,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/mkdir -p ~\/\.gemini\/antigravity-cli\/skills/i)).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/mkdir -p ~\/\.gemini\/antigravity-cli\/skills/i)).toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("supports keyboard arrow switching between tabs", async () => {
    const user = userEvent.setup();
    renderInstall();

    const globalTab = screen.getByRole("tab", {
      name: /Global Machine Installation \(Recommended\)/i,
    });
    const localTab = screen.getByRole("tab", {
      name: /Per-Project Installation/i,
    });

    globalTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(localTab).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{ArrowLeft}");
    expect(globalTab).toHaveAttribute("aria-selected", "true");
  });

  it("copies agent prompt, shell commands, EGM command, and verification commands", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderInstall();

    const copyPromptBtn = screen.getByRole("button", { name: /Copy agent prompt/i });
    await user.click(copyPromptBtn);
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("Install AEGIS globally from https://github.com/Saifallah-star/AEGIS:")
    );
    expect(copyPromptBtn).toHaveTextContent("Copied");

    const toggle = screen.getByRole("button", { name: /Manual shell commands/i });
    await user.click(toggle);

    const copyShellBtn = screen.getByRole("button", { name: /Copy shell commands/i });
    await user.click(copyShellBtn);
    expect(writeText).toHaveBeenLastCalledWith(
      expect.stringContaining("mkdir -p ~/.gemini/antigravity-cli/skills ~/.gemini/antigravity-cli/agents")
    );

    const copyEgmBtn = screen.getByRole("button", { name: /Copy EGM install command/i });
    await user.click(copyEgmBtn);
    expect(writeText).toHaveBeenLastCalledWith(
      "agy plugin install https://github.com/google/elephant-goldfish-model"
    );

    const copyVerifyBtn = screen.getByRole("button", { name: /Copy validation command/i });
    await user.click(copyVerifyBtn);
    expect(writeText).toHaveBeenLastCalledWith(
      "python3 scripts/validate_skills.py --strict"
    );
  });

  it("shows fallback hint when clipboard write fails", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderInstall();

    const copyPromptBtn = screen.getByRole("button", { name: /Copy agent prompt/i });
    await user.click(copyPromptBtn);
    expect(await screen.findByText(/Press Ctrl\/Cmd\+C to copy/i)).toBeInTheDocument();
  });

  it("renders Optional Google EGM Plugin and Verification section", () => {
    renderInstall();

    expect(screen.getAllByText(/Optional & Verify/i).length).toBeGreaterThan(0);
    expect(
      screen.getByText("agy plugin install https://github.com/google/elephant-goldfish-model")
    ).toBeInTheDocument();
    expect(screen.getByText(/zero-context/i)).toBeInTheDocument();
    expect(screen.getAllByText(/\/aegis-setup/).length).toBeGreaterThan(0);
    expect(
      screen.getByText("python3 scripts/validate_skills.py --strict")
    ).toBeInTheDocument();
  });

  it("contains zero references to unmerged PR features", () => {
    const { container } = renderInstall();
    const text = container.textContent ?? "";
    for (const forbidden of FORBIDDEN_STRINGS) {
      expect(text).not.toContain(forbidden);
    }
  });
});
