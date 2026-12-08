// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ShellLayout, type ShellSlots } from "@/components/app-shell/ShellLayout";
import { ShellStatusBar, type ShellStatusBarData } from "@/components/app-shell/ShellStatusBar";
import type { ActiveSessionRow } from "@/lib/shared/running-sessions";
import { I18nProvider } from "@/hooks/useI18n";
import {
  SHELL_DESKTOP_LAYOUT,
  SHELL_LAYOUT_SIZES,
  clampTerminalHeight,
  hasRegion,
  omitRegions,
  regionSpec,
  regionsInGroup,
  resolveShellLayoutMode,
  resolveTerminalHeight,
  rightPanelWidth,
  sidebarWidth,
  type ShellLayout as ShellLayoutConfig,
  type ShellLayoutState,
  type ShellRegionId,
} from "@/lib/shared/shell-layout";

const openState: ShellLayoutState = {
  sidebarOpen: true,
  chatCollapsed: false,
  mainViewCollapsed: true,
  terminalOpen: true,
  terminalFullscreen: false,
  terminalHeight: 200,
  rightPanelMode: "normal",
};

function slot(name: string): ReactNode {
  return createElement("div", { "data-slot": name });
}

function regionSlot(id: string): ReactNode {
  return createElement("div", { "data-shell-region": id });
}

function slots(): ShellSlots {
  return {
    sidebar: slot("sidebar"),
    chat: slot("chat"),
    mainView: slot("mainView"),
    terminal: slot("terminal"),
    rightPanel: slot("rightPanel"),
    statusBar: regionSlot("statusBar"),
    rightBar: regionSlot("rightBar"),
  };
}

describe("shell layout mode", () => {
  it("calls a viewport narrower than 768 wide narrow and 768 itself wide", () => {
    expect(
      resolveShellLayoutMode({ viewportWidth: 767, viewportHeight: 900, coarsePointer: false }),
    ).toBe("narrow");
    expect(
      resolveShellLayoutMode({ viewportWidth: 768, viewportHeight: 900, coarsePointer: false }),
    ).toBe("wide");
  });

  it("calls a wide viewport with a coarse pointer narrow only while it is short", () => {
    expect(
      resolveShellLayoutMode({ viewportWidth: 800, viewportHeight: 500, coarsePointer: true }),
    ).toBe("narrow");
    expect(
      resolveShellLayoutMode({ viewportWidth: 800, viewportHeight: 900, coarsePointer: true }),
    ).toBe("wide");
    expect(
      resolveShellLayoutMode({ viewportWidth: 800, viewportHeight: 500, coarsePointer: false }),
    ).toBe("wide");
  });

  it("calls a narrow viewport narrow whatever the pointer is", () => {
    expect(
      resolveShellLayoutMode({ viewportWidth: 360, viewportHeight: 800, coarsePointer: false }),
    ).toBe("narrow");
  });
});

describe("shell layout configuration", () => {
  it("lists the regions in render order", () => {
    expect(SHELL_DESKTOP_LAYOUT.regions.map((region) => region.id)).toEqual([
      "sidebar",
      "chat",
      "mainView",
      "terminal",
      "rightPanel",
      "statusBar",
      "rightBar",
    ]);
  });

  it("keeps the sizes the shell shipped with", () => {
    expect(SHELL_DESKTOP_LAYOUT.sizes).toEqual({
      sidebarRatio: 0.18,
      rightPanelRatio: 0.32,
      minChatHeight: 240,
      minTerminalHeight: 80,
      defaultTerminalHeight: 200,
      statusBarHeight: 26,
      statusBarMinHeight: 20,
    });
    expect(SHELL_DESKTOP_LAYOUT.terminalHeightStorageKey).toBe("pi-terminal-panel-height");
    expect(SHELL_DESKTOP_LAYOUT.sidebarOpenByDefault).toBe(true);
    expect(SHELL_DESKTOP_LAYOUT.narrowMediaQuery).toBe("(max-width: 767px)");
  });

  it("describes how each region collapses", () => {
    expect(regionSpec(SHELL_DESKTOP_LAYOUT, "sidebar")?.collapse).toBe("overlay");
    for (const id of ["chat", "mainView", "terminal", "rightPanel"] as const) {
      expect(regionSpec(SHELL_DESKTOP_LAYOUT, id)?.collapse).toBe("inline");
    }
    for (const id of ["statusBar", "rightBar"] as const) {
      expect(regionSpec(SHELL_DESKTOP_LAYOUT, id)?.collapse).toBe("none");
    }
  });

  it("drops a region through configuration alone", () => {
    const withoutRightPanel = omitRegions(SHELL_DESKTOP_LAYOUT, ["rightPanel"]);
    const dropped = SHELL_DESKTOP_LAYOUT.regions
      .filter((region) => !hasRegion(withoutRightPanel, region.id))
      .map((region) => region.id);

    expect(dropped).toEqual(["rightPanel"]);
    expect(withoutRightPanel.sizes).toEqual(SHELL_DESKTOP_LAYOUT.sizes);
    expect(regionsInGroup(withoutRightPanel, "row").map((region) => region.id)).toEqual([
      "sidebar",
      "rightBar",
    ]);
  });

  it("turns the sizes into the width tokens the panels use", () => {
    expect(sidebarWidth(SHELL_DESKTOP_LAYOUT, openState)).toBe("18%");
    expect(sidebarWidth(SHELL_DESKTOP_LAYOUT, { ...openState, sidebarOpen: false })).toBe(0);
    expect(rightPanelWidth(SHELL_DESKTOP_LAYOUT, openState)).toBe("32%");
    expect(rightPanelWidth(SHELL_DESKTOP_LAYOUT, { ...openState, rightPanelMode: "closed" })).toBe(0);
  });

  it("clamps the terminal between its minimum and the room left for the chat", () => {
    expect(clampTerminalHeight(SHELL_LAYOUT_SIZES, 600, 900)).toBe(600);
    expect(clampTerminalHeight(SHELL_LAYOUT_SIZES, 10, 900)).toBe(80);
    expect(clampTerminalHeight(SHELL_LAYOUT_SIZES, 5000, 900)).toBe(600);
  });

  it("restores a stored terminal height only when it still fits", () => {
    expect(resolveTerminalHeight(SHELL_LAYOUT_SIZES, "500", 900)).toBe(500);
    expect(resolveTerminalHeight(SHELL_LAYOUT_SIZES, null, 900)).toBe(200);
    expect(resolveTerminalHeight(SHELL_LAYOUT_SIZES, "40", 900)).toBe(200);
    expect(resolveTerminalHeight(SHELL_LAYOUT_SIZES, "5000", 900)).toBe(200);
  });

  it("carries no per-environment switches", () => {
    expect(Object.keys(SHELL_DESKTOP_LAYOUT).sort()).toEqual([
      "narrowMediaQuery",
      "regions",
      "sidebarOpenByDefault",
      "sizes",
      "terminalHeightStorageKey",
    ]);
  });
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 768 });
});

function render(state: ShellLayoutState = openState) {
  act(() => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(ShellLayout, {
          layout: SHELL_DESKTOP_LAYOUT,
          state,
          slots: slots(),
          onCloseSidebar: () => {},
          onTerminalDragStart: () => {},
        }),
      ),
    );
  });
}

function stubViewport(width: number, height: number, coarsePointer = false): void {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  window.matchMedia = ((query: string) => ({
    matches: coarsePointer && query.includes("pointer: coarse"),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
}

function renderRegions(): string[] {
  return [...container.querySelectorAll("[data-shell-region]")].map(
    (element) => element.getAttribute("data-shell-region") ?? "",
  );
}

function region(id: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(`[data-shell-region="${id}"]`);
  if (!element) throw new Error(`missing region ${id}`);
  return element;
}

function withRegionOrder(ids: string[]): ShellLayoutConfig {
  return {
    ...SHELL_DESKTOP_LAYOUT,
    regions: ids.map((id) => {
      const spec = regionSpec(SHELL_DESKTOP_LAYOUT, id as ShellRegionId);
      if (!spec) throw new Error(`missing region spec ${id}`);
      return spec;
    }),
  };
}

describe("ShellLayout", () => {
  it("renders the regions in the order the configuration gives", () => {
    render();
    expect(renderRegions()).toEqual([
      "sidebar",
      "chat",
      "mainView",
      "terminal",
      "rightPanel",
      "statusBar",
      "rightBar",
    ]);
  });

  it("stacks the center regions in the order the configuration gives", () => {
    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(ShellLayout, {
            layout: withRegionOrder([
              "sidebar",
              "mainView",
              "chat",
              "terminal",
              "rightPanel",
              "statusBar",
              "rightBar",
            ]),
            state: openState,
            slots: slots(),
            onCloseSidebar: () => {},
            onTerminalDragStart: () => {},
          }),
        ),
      );
    });
    expect(renderRegions().slice(1, 4)).toEqual(["mainView", "chat", "terminal"]);
  });

  it("sizes the sidebar and the right panel from the configuration", () => {
    render();
    expect(region("sidebar").style.width).toBe("18%");
    expect(region("sidebar").style.minWidth).toBe("18%");
    expect(region("rightPanel").style.width).toBe("32%");
    expect(region("rightPanel").className).toBe("right-panel-container right-panel-normal");
  });

  it("collapses the sidebar and the right panel to zero width", () => {
    render({ ...openState, sidebarOpen: false, rightPanelMode: "closed" });
    expect(region("sidebar").style.width).toBe("0px");
    expect(region("sidebar").className).toBe("sidebar-container sidebar-closed");
    expect(region("rightPanel").style.width).toBe("0px");
  });

  it("keeps the chat card tall enough and hides it while collapsed", () => {
    render();
    expect(region("chat").style.minHeight).toBe("240px");
    expect(region("chat").style.display).toBe("flex");

    render({ ...openState, chatCollapsed: true });
    expect(region("chat").style.minHeight).toBe("0px");
    expect(region("chat").style.display).toBe("none");
  });

  it("gives the terminal its height and shows the drag handle only while it can grow", () => {
    render();
    expect(region("terminal").style.flexBasis).toBe("200px");

    render({ ...openState, terminalOpen: false });
    expect(region("terminal").style.flexBasis).toBe("0px");
  });

  it("takes a region away when the configuration drops it", () => {
    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(ShellLayout, {
            layout: omitRegions(SHELL_DESKTOP_LAYOUT, ["rightPanel", "statusBar"]),
            state: openState,
            slots: slots(),
            onCloseSidebar: () => {},
            onTerminalDragStart: () => {},
          }),
        ),
      );
    });
    expect(renderRegions()).toEqual(["sidebar", "chat", "mainView", "terminal", "rightBar"]);
  });

  it("keeps the sidebar overlay inert while the sidebar is closed", () => {
    render({ ...openState, sidebarOpen: false });
    const backdrop = container.querySelector<HTMLElement>(".sidebar-overlay-backdrop");
    expect(backdrop?.style.pointerEvents).toBe("none");
    expect(backdrop?.style.opacity).toBe("0");
  });

  it("keeps the desktop right panel inline on a narrow screen", () => {
    stubViewport(700, 900);

    render();

    expect(region("rightPanel").style.position).toBe("");
    expect(region("rightPanel").style.width).toBe("32%");
    expect(region("rightPanel").style.minWidth).toBe("32%");
  });

  it("overlays the right panel on a narrow screen where the layout asks for it", () => {
    stubViewport(700, 900);

    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(ShellLayout, {
            layout: {
              ...SHELL_DESKTOP_LAYOUT,
              regions: SHELL_DESKTOP_LAYOUT.regions.map((spec) =>
                spec.id === "rightPanel" ? { ...spec, collapse: "overlay" as const } : spec,
              ),
            },
            state: openState,
            slots: slots(),
            onCloseSidebar: () => {},
            onTerminalDragStart: () => {},
          }),
        ),
      );
    });

    expect(region("rightPanel").style.position).toBe("fixed");
    expect(region("rightPanel").style.width).toBe("88%");
  });
});

describe("ShellStatusBar", () => {
  const data: ShellStatusBarData = {
    os: "darwin",
    shell: "zsh",
    channels: 2,
    git: { branch: "main", changedFiles: 2, additions: 3, deletions: 1 },
    today: { tokens: 12345, cost: 0.05 },
    session: {
      inputTokens: 1000,
      inputTokensWithCache: 1500,
      outputTokens: 420,
      totalTokens: 1920,
      cacheReadTokens: 500,
      cacheWriteTokens: 0,
      costTotal: 0.12,
      cacheHitRate: 0.25,
      avgTtftMs: 800,
      avgGenerationTps: 40,
    },
  };

  const runningSessions: ActiveSessionRow[] = [
    { id: "s1", title: "Refactor the parser", cwd: "/home/me/pi-work" },
    { id: "s2", title: "Write the docs", cwd: "/home/me/site" },
  ];

  function renderStatusBar(
    statusBar: ShellStatusBarData = data,
    sessions: ActiveSessionRow[] = runningSessions,
    onOpenActiveSession: (id: string) => void = () => {},
  ) {
    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(ShellStatusBar, {
            sizes: SHELL_LAYOUT_SIZES,
            statusBar,
            runningSessions: sessions,
            terminalOpen: false,
            onToggleTerminal: () => {},
            onOpenGitDiff: () => {},
            onOpenActiveSession,
          }),
        ),
      );
    });
  }

  function activeRows(): HTMLElement[] {
    return [...document.body.querySelectorAll<HTMLElement>("[data-active-session]")];
  }

  it("keeps the machine, git and active entries as buttons and the rest as text", () => {
    renderStatusBar();
    const bar = container.querySelector<HTMLElement>('[data-shell-region="statusBar"]');
    const children = [...(bar?.children ?? [])];
    expect(children.map((child) => child.tagName)).toEqual([
      "BUTTON",
      "BUTTON",
      "BUTTON",
      "SPAN",
      ...Array(7).fill("SPAN"),
      "SPAN",
    ]);
  });

  it("keeps the entry order and the counter labels", () => {
    renderStatusBar();
    const text = container.textContent ?? "";
    expect(text).toContain("darwin : zsh");
    expect(text).toContain("main");
    expect(text).toContain("+3");
    expect(text).toContain("-1");
    expect(text).toContain("Active sessions: 2");
    expect(text).toContain("Channels: 2");
    expect(text).toContain("Today: 1,2345 tokens $0.0500");
    expect(text.indexOf("Active sessions: 2")).toBeLessThan(text.indexOf("Channels: 2"));
  });

  it("lists the running sessions only after the active counter is clicked", () => {
    renderStatusBar();

    expect(activeRows()).toHaveLength(0);

    act(() => {
      container.querySelector<HTMLElement>('[data-shell-active-trigger]')?.click();
    });

    expect(activeRows().map((row) => row.textContent)).toEqual([
      "Refactor the parserpi-work",
      "Write the docssite",
    ]);
  });

  it("reports the clicked running session and closes the list", () => {
    const opened: string[] = [];
    renderStatusBar(data, runningSessions, (id) => opened.push(id));

    act(() => {
      container.querySelector<HTMLElement>('[data-shell-active-trigger]')?.click();
    });
    act(() => {
      activeRows()[1]?.click();
    });

    expect(opened).toEqual(["s2"]);
    expect(activeRows()).toHaveLength(0);
  });

  it("explains an empty list instead of opening an empty popover", () => {
    renderStatusBar(data, []);

    expect(container.textContent).toContain("Active sessions: 0");

    act(() => {
      container.querySelector<HTMLElement>('[data-shell-active-trigger]')?.click();
    });

    expect(document.body.textContent).toContain("No running sessions");
  });

  it("formats the session usage next to the global counters", () => {
    renderStatusBar();
    const text = container.textContent ?? "";
    expect(text).toContain("In 1.5k");
    expect(text).toContain("Out 420");
    expect(text).toContain("Total 1.9k");
    expect(text).toContain("Cache 25%");
  });

  it("sizes the bar from the layout", () => {
    renderStatusBar();
    const bar = container.querySelector<HTMLElement>('[data-shell-region="statusBar"]');
    expect(bar?.style.height).toBe("26px");
    expect(bar?.style.minHeight).toBe("20px");
  });

  it("drops the git entry when the workspace is not a repository", () => {
    renderStatusBar({ ...data, git: { branch: null, changedFiles: 0, additions: 0, deletions: 0 } });
    const bar = container.querySelector<HTMLElement>('[data-shell-region="statusBar"]');
    expect(bar?.querySelectorAll("button").length).toBe(2);
  });
});
