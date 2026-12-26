import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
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

    // Hovering near the middle of the ruler activates overview mode and compresses 0-100 ticks
    vi.useFakeTimers();
    try {
      dispatchPointer(slider, "pointermove", { clientY: 400 });
      act(() => {
        vi.advanceTimersByTime(800);
      });
      expect(slider).toHaveAttribute("data-ruler-mode", "overview");
      const centerTick = slider.querySelector('[data-tick-index="50"]');
      const farTick = slider.querySelector('[data-tick-index="0"]');
      expect(Number(centerTick?.getAttribute("data-influence"))).toBeGreaterThan(0.8);
      expect(Number(farTick?.getAttribute("data-influence"))).toBeLessThan(0.1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores proximity hovers outside the ruler and supports strict hover-to-pick overview", () => {
    vi.useFakeTimers();
    try {
      renderRoute("/");

      const slider = screen.getByRole("slider", { name: "Page position" });
      const nav = screen.getByRole("navigation", { name: "Sections" });
      const perfBtn = within(nav).getByRole("button", { name: /02\s+Performance$/i });
      const viewportBox = screen.getByTestId("ruler-viewport-box");

      // 1. Right-edge proximity outside the ruler does NOT activate overview or magnify ticks
      expect(slider).toHaveAttribute("data-ruler-mode", "scroll");
      dispatchPointer(window.document.body, "pointermove", {
        clientX: Math.max(0, window.innerWidth - 120),
        clientY: 400,
      });
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(slider).toHaveAttribute("data-ruler-mode", "scroll");
      const tick50Idle = slider.querySelector('[data-tick-index="50"]');
      expect(tick50Idle?.getAttribute("data-influence")).toBe("0.000");

      // 2. Hovering a section button alone without entering the ruler does NOT open overview
      fireEvent.pointerEnter(perfBtn);
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(slider).toHaveAttribute("data-ruler-mode", "scroll");

      // 3. Hovering directly on the ruler opens overview, shows viewport box, and lays titles horizontally
      fireEvent.pointerEnter(slider);
      dispatchPointer(slider, "pointermove", { clientY: 400 });
      act(() => {
        vi.advanceTimersByTime(800);
      });
      expect(slider).toHaveAttribute("data-ruler-mode", "overview");
      expect(Number(viewportBox.style.opacity)).toBeGreaterThan(0.9);
      const tick100 = slider.querySelector('[data-tick-index="100"]')?.parentElement;
      expect(tick100?.style.visibility).toBe("visible");

      for (const label of [
        "AEGIS",
        "Performance",
        "Workflows",
        "Catalog",
        "Guide",
        "Install",
      ]) {
        const btn = within(nav).getByRole("button", { name: new RegExp(`\\d+\\s+${label}$`, "i") });
        const span = btn.querySelector("span");
        expect(span?.style.transform).toContain("rotate(0.0deg)");
      }

      // 4. Moving from the ruler onto a title keeps overview open and clicking jumps to the section
      const perfEl = document.getElementById("performance");
      const scrollSpy = vi.fn();
      if (perfEl) {
        perfEl.scrollIntoView = scrollSpy;
      }
      fireEvent.pointerLeave(slider);
      act(() => {
        vi.advanceTimersByTime(50);
      });
      fireEvent.pointerEnter(perfBtn);
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(slider).toHaveAttribute("data-ruler-mode", "overview");
      fireEvent.click(perfBtn);
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      // 5. Leaving both the ruler and the nav returns to scroll mode after bridge timeout
      fireEvent.pointerLeave(perfBtn);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(slider).toHaveAttribute("data-ruler-mode", "scroll");
      expect(viewportBox.style.opacity).toBe("0");
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses the kinetic ruler word as the sole large desktop section title with scrim", () => {
    vi.useFakeTimers();
    const origScrollHeight = Object.getOwnPropertyDescriptor(document.documentElement, "scrollHeight");
    const origInnerHeight = Object.getOwnPropertyDescriptor(window, "innerHeight");
    const origScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    const origGetRect = Element.prototype.getBoundingClientRect;

    try {
      Object.defineProperty(document.documentElement, "scrollHeight", {
        value: 5800,
        configurable: true,
      });
      Object.defineProperty(window, "innerHeight", {
        value: 800,
        configurable: true,
      });
      Object.defineProperty(window, "scrollY", {
        value: 0,
        writable: true,
        configurable: true,
      });

      const sectionIds = ["agents", "performance", "workflows", "catalog", "guide", "install"];
      Element.prototype.getBoundingClientRect = function () {
        const idx = sectionIds.indexOf(this.id);
        if (idx >= 0) {
          const top = idx * 1000 - window.scrollY;
          return {
            top,
            bottom: top + 900,
            left: 0,
            right: 1200,
            width: 1200,
            height: 900,
            x: 0,
            y: top,
            toJSON: () => {},
          } as DOMRect;
        }
        return origGetRect.call(this);
      };

      renderRoute("/");

      const nav = screen.getByRole("navigation", { name: "Sections" });
      const agentsBtn = within(nav).getByRole("button", { name: /01\s+AEGIS$/i });
      const perfBtn = within(nav).getByRole("button", { name: /02\s+Performance$/i });
      const scrim = screen.getByTestId("ruler-title-scrim");

      expect(agentsBtn).toHaveAttribute("data-kinetic-stage", "hero");
      expect(Number(scrim.style.opacity)).toBe(0);

      const spans = agentsBtn.querySelectorAll("span");
      expect(spans).toHaveLength(5);
      expect(spans[0].className).toContain("font-wordmark");
      expect(spans[0].className).toContain("text-[42px]");

      for (const label of ["Performance", "Workflows", "Catalog", "Guide", "Install"]) {
        const btn = within(nav).getByRole("button", { name: new RegExp(`\\d+\\s+${label}$`, "i") });
        expect(btn).toHaveAttribute("data-kinetic-stage", "queued");
      }

      const heroWordmark = document.getElementById("hero-aegis-wordmark");
      expect(heroWordmark).not.toBeNull();
      expect(heroWordmark?.className).toContain("font-wordmark");
      expect(heroWordmark?.className).toContain("lg:invisible");

      const parseTranslateY = (el: Element) => {
        const m = (el as HTMLElement).style.transform.match(/translate3d\([^,]+,\s*([-\d.]+)px/);
        return m ? Number(m[1]) : 0;
      };

      // Tiny scroll (~2% of maxScroll): S (last char) moves closer to dock (y=0) than A (first char)
      Object.defineProperty(window, "scrollY", { value: 100, writable: true, configurable: true });
      fireEvent.scroll(window);
      act(() => {
        vi.advanceTimersByTime(600);
      });
      const yA = parseTranslateY(spans[0]);
      const yS = parseTranslateY(spans[4]);
      expect(Math.abs(yS)).toBeLessThan(Math.abs(yA));
      expect(perfBtn).toHaveAttribute("data-kinetic-stage", "queued");

      // By ~6% scroll: AEGIS is fully docked ("active") and Performance is still "queued"
      Object.defineProperty(window, "scrollY", { value: 300, writable: true, configurable: true });
      fireEvent.scroll(window);
      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(agentsBtn).toHaveAttribute("data-kinetic-stage", "active");
      expect(perfBtn).toHaveAttribute("data-kinetic-stage", "queued");
      expect(Number(scrim.style.opacity)).toBe(1);

      const perfEyebrow = screen.getByText(
        (_, el) => el?.tagName === "P" && el.textContent === "02/Performance"
      );
      expect(perfEyebrow.closest(".sticky")?.className).toContain("lg:hidden");
    } finally {
      Element.prototype.getBoundingClientRect = origGetRect;
      if (origScrollHeight) Object.defineProperty(document.documentElement, "scrollHeight", origScrollHeight);
      if (origInnerHeight) Object.defineProperty(window, "innerHeight", origInnerHeight);
      if (origScrollY) Object.defineProperty(window, "scrollY", origScrollY);
      vi.useRealTimers();
    }
  });

  it("highlights the Install link in the top navigation bar", () => {
    renderRoute("/");

    const mainNav = screen.getByRole("navigation", { name: "Main" });
    const installLink = within(mainNav).getByRole("link", { name: "Install" });
    expect(installLink).toHaveAttribute("data-nav-highlight", "true");
    const labelSpan = installLink.querySelector("span span") ?? installLink.querySelector("span");
    expect(labelSpan?.className).toContain("bg-[#DCDCD8]");
    expect(labelSpan?.className).toContain("text-[#121316]");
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
