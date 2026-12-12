// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ShellLayout, type ShellSlots } from "@/components/app-shell/ShellLayout";
import { NarrowBottomBar } from "@/components/app-shell/NarrowBottomBar";
import { NarrowTopBar } from "@/components/app-shell/NarrowTopBar";
import type { PanelMode } from "@/lib/shared/panelTabs";
import { ShellStatusBar, type ShellStatusBarData } from "@/components/app-shell/ShellStatusBar";
import type { ActiveSessionRow } from "@/lib/shared/running-sessions";
import { I18nProvider } from "@/hooks/useI18n";
import { setVoiceInputEntry } from "@/hooks/voiceInputStore";
import {
  SHELL_DESKTOP_LAYOUT,
  SHELL_DESKTOP_MEDIA,
  SHELL_LAYOUT_SIZES,
  SHELL_NARROW_MEDIA,
  sidebarInitiallyOpen,
  clampTerminalHeight,
  hasRegion,
  omitRegions,
  regionSpec,
  regionsInGroup,
  resolveShellLayoutMode,
  resolveTerminalHeight,
  terminalRegionBox,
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

function resolveClamp(width: string | number, viewport: number): number {
  if (typeof width !== "string") return width;
  const [min, ratio, max] = width
    .replace(/^clamp\(|\)$/g, "")
    .split(",")
    .map((part) => part.trim());
  const preferred = (parseFloat(ratio) / 100) * viewport;
  return Math.min(Math.max(preferred, parseFloat(min)), parseFloat(max));
}

function clampBetween(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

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
    narrowTopBar: slot("narrowTopBar"),
    narrowBottomBar: slot("narrowBottomBar"),
  };
}

describe("shell layout mode", () => {
  it("calls a viewport narrower than 768 wide narrow and 768 itself wide", () => {
    expect(resolveShellLayoutMode({ viewportWidth: 767, viewportHeight: 900, coarsePointer: false })).toBe("narrow");
    expect(resolveShellLayoutMode({ viewportWidth: 768, viewportHeight: 900, coarsePointer: false })).toBe("wide");
  });

  it("calls a wide viewport with a coarse pointer narrow only while it is short", () => {
    expect(resolveShellLayoutMode({ viewportWidth: 800, viewportHeight: 500, coarsePointer: true })).toBe("narrow");
    expect(resolveShellLayoutMode({ viewportWidth: 800, viewportHeight: 900, coarsePointer: true })).toBe("wide");
    expect(resolveShellLayoutMode({ viewportWidth: 800, viewportHeight: 500, coarsePointer: false })).toBe("wide");
  });

  it("calls a narrow viewport narrow whatever the pointer is", () => {
    expect(resolveShellLayoutMode({ viewportWidth: 360, viewportHeight: 800, coarsePointer: false })).toBe("narrow");
  });

  it("spells the same criterion out for css, narrow and desktop complementing each other", () => {
    expect(SHELL_NARROW_MEDIA).toBe("(max-width: 767px), (pointer: coarse) and (max-height: 559px)");
    expect(SHELL_DESKTOP_MEDIA).toBe(
      "(min-width: 768px) and (pointer: fine), (min-width: 768px) and (min-height: 560px)",
    );
  });

  it("opens the sidebar by default at width and keeps it shut on a narrow screen", () => {
    expect(sidebarInitiallyOpen(true, false)).toBe(true);
    expect(sidebarInitiallyOpen(true, true)).toBe(false);
    expect(sidebarInitiallyOpen(false, false)).toBe(false);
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
      sidebarMinWidth: 220,
      sidebarMaxWidth: 300,
      rightPanelRatio: 0.32,
      rightPanelMinWidth: 280,
      rightPanelMaxWidth: 420,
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
    expect(regionsInGroup(withoutRightPanel, "row").map((region) => region.id)).toEqual(["sidebar", "rightBar"]);
  });

  it("turns the sizes into the width tokens the panels use", () => {
    const sizes = SHELL_LAYOUT_SIZES;
    expect(sidebarWidth(SHELL_DESKTOP_LAYOUT, openState)).toBe(
      `clamp(${sizes.sidebarMinWidth}px, ${percent(sizes.sidebarRatio)}, ${sizes.sidebarMaxWidth}px)`,
    );
    expect(sidebarWidth(SHELL_DESKTOP_LAYOUT, { ...openState, sidebarOpen: false })).toBe(0);
    expect(rightPanelWidth(SHELL_DESKTOP_LAYOUT, openState)).toBe(
      `clamp(${sizes.rightPanelMinWidth}px, ${percent(sizes.rightPanelRatio)}, ${sizes.rightPanelMaxWidth}px)`,
    );
    expect(rightPanelWidth(SHELL_DESKTOP_LAYOUT, { ...openState, rightPanelMode: "closed" })).toBe(0);
  });

  it("keeps both column widths inside their bounds at every window width", () => {
    const sizes = SHELL_LAYOUT_SIZES;
    const viewports = [1024, 1440, 2560];
    const widths = (width: string | number): number[] => viewports.map((viewport) => resolveClamp(width, viewport));
    const sidebar = widths(sidebarWidth(SHELL_DESKTOP_LAYOUT, openState));
    const rightPanel = widths(rightPanelWidth(SHELL_DESKTOP_LAYOUT, openState));

    expect(sidebar).toEqual(
      viewports.map((viewport) =>
        clampBetween(viewport * sizes.sidebarRatio, sizes.sidebarMinWidth, sizes.sidebarMaxWidth),
      ),
    );
    expect(rightPanel).toEqual(
      viewports.map((viewport) =>
        clampBetween(viewport * sizes.rightPanelRatio, sizes.rightPanelMinWidth, sizes.rightPanelMaxWidth),
      ),
    );
    for (const width of sidebar) {
      expect(width).toBeGreaterThanOrEqual(sizes.sidebarMinWidth);
      expect(width).toBeLessThanOrEqual(sizes.sidebarMaxWidth);
    }
    for (const width of rightPanel) {
      expect(width).toBeGreaterThanOrEqual(sizes.rightPanelMinWidth);
      expect(width).toBeLessThanOrEqual(sizes.rightPanelMaxWidth);
    }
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

describe("terminal region box", () => {
  const base = { terminalOpen: true, terminalFullscreen: false, terminalHeight: 200 };

  it("keeps the dragged pixel height on the wide layout", () => {
    expect(terminalRegionBox(base, false)).toEqual({ flexGrow: 0, flexShrink: 0, flexBasis: 200 });
  });

  it("gives the wide layout the whole column when full screen", () => {
    expect(terminalRegionBox({ ...base, terminalFullscreen: true }, false)).toEqual({
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 0,
    });
  });

  it("switches the narrow layout between half and full instead of a pixel height", () => {
    expect(terminalRegionBox(base, true)).toEqual({ flexGrow: 0, flexShrink: 0, flexBasis: "50%" });
    expect(terminalRegionBox({ ...base, terminalFullscreen: true }, true)).toEqual({
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 0,
    });
  });

  it("collapses to nothing when the terminal is closed", () => {
    expect(terminalRegionBox({ ...base, terminalOpen: false }, true)).toEqual({
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 0,
    });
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

function render(state: ShellLayoutState = openState, mode?: "wide" | "narrow", overlay?: boolean) {
  act(() => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(ShellLayout, {
          layout: SHELL_DESKTOP_LAYOUT,
          mode,
          overlay,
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

function backdrop(): HTMLElement | null {
  return container.querySelector<HTMLElement>(".sidebar-overlay-backdrop");
}

function dragHandle(): HTMLElement | null {
  return container.querySelector<HTMLElement>("[data-shell-terminal-handle]");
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
    expect(renderRegions()).toEqual(["sidebar", "chat", "mainView", "terminal", "rightPanel", "statusBar", "rightBar"]);
  });

  it("stacks the center regions in the order the configuration gives", () => {
    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(ShellLayout, {
            layout: withRegionOrder(["sidebar", "mainView", "chat", "terminal", "rightPanel", "statusBar", "rightBar"]),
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
    expect(region("sidebar").style.width).toBe("clamp(220px, 18%, 300px)");
    expect(region("sidebar").style.minWidth).toBe("clamp(220px, 18%, 300px)");
    expect(region("rightPanel").style.width).toBe("clamp(280px, 32%, 420px)");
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

  it("keeps the desktop right panel inline beside the message column", () => {
    stubViewport(1200, 900);

    render();

    expect(region("rightPanel").style.position).toBe("");
    expect(region("rightPanel").style.width).toBe("clamp(280px, 32%, 420px)");
    expect(region("rightPanel").style.minWidth).toBe("clamp(280px, 32%, 420px)");
    expect(region("rightPanel").hasAttribute("data-shell-overlay")).toBe(false);
  });

  it("leaves the desktop shell without narrow-only parts", () => {
    render();

    expect(renderRegions()).toEqual(["sidebar", "chat", "mainView", "terminal", "rightPanel", "statusBar", "rightBar"]);
    expect(container.querySelector("[data-shell-bar]")).toBeNull();
    expect(region("sidebar").hasAttribute("data-shell-drawer")).toBe(false);
  });
});

describe("narrow shell", () => {
  it("keeps the top bar, the message column and the bottom bar only", () => {
    stubViewport(360, 800);

    render();

    expect(renderRegions()).toEqual(["sidebar", "chat", "mainView", "terminal", "rightPanel"]);
    expect(container.querySelector('[data-shell-bar="top"]')).not.toBeNull();
    expect(container.querySelector('[data-shell-bar="bottom"]')).not.toBeNull();
  });

  it("fills the visible viewport height", () => {
    stubViewport(360, 800);

    render();

    expect((container.firstElementChild as HTMLElement).style.height).toBe("100dvh");
  });

  it("lets the message column shrink to whatever the keyboard leaves", () => {
    stubViewport(360, 800);

    render();

    expect(region("chat").style.minHeight).toBe("0px");
    expect(region("chat").style.flex).toBe("1 1 0%");
  });

  it("takes the shut drawer out of the tab order and the accessibility tree", () => {
    stubViewport(360, 800);

    render({ ...openState, sidebarOpen: false });

    expect(region("sidebar").hasAttribute("inert")).toBe(true);

    render({ ...openState, sidebarOpen: true });

    expect(region("sidebar").hasAttribute("inert")).toBe(false);
  });

  it("stays on the wide layout when the caller pins the mode, whatever the viewport", () => {
    stubViewport(360, 800);

    render(openState, "wide");

    expect(renderRegions()).toEqual(["sidebar", "chat", "mainView", "terminal", "rightPanel", "statusBar", "rightBar"]);
    expect(container.querySelector("[data-shell-bar]")).toBeNull();
    expect(region("sidebar").hasAttribute("inert")).toBe(false);
  });

  it("still overlays the right panel when a wide shell asks for overlays, without bars", () => {
    stubViewport(360, 800);

    render(openState, "wide", true);

    expect(region("rightPanel").style.position).toBe("fixed");
    expect(region("rightPanel").style.width).toBe("88%");
    expect(container.querySelector("[data-shell-bar]")).toBeNull();
    expect(backdrop()?.style.pointerEvents).toBe("auto");
  });

  it("keeps the drawer shut behind an inert backdrop until it is opened", () => {
    stubViewport(360, 800);

    render({ ...openState, sidebarOpen: false });

    expect(region("sidebar").getAttribute("data-shell-drawer")).toBe("closed");
    expect(backdrop()?.getAttribute("aria-hidden")).toBe("true");
    expect(backdrop()?.style.pointerEvents).toBe("none");

    render({ ...openState, sidebarOpen: true });

    expect(region("sidebar").getAttribute("data-shell-drawer")).toBe("open");
    expect(backdrop()?.getAttribute("aria-hidden")).toBe("false");
    expect(backdrop()?.style.pointerEvents).toBe("auto");
  });

  it("sizes the terminal by half and full tiers and drops the drag handle", () => {
    stubViewport(360, 800);

    render();

    expect(region("terminal").style.flexBasis).toBe("50%");
    expect(dragHandle()).toBeNull();

    render({ ...openState, terminalFullscreen: true });

    expect(region("terminal").style.flexGrow).toBe("1");
    expect(dragHandle()).toBeNull();
  });

  it("keeps the pixel height and the drag handle on the wide layout", () => {
    render();

    expect(region("terminal").style.flexBasis).toBe("200px");
    expect(dragHandle()).not.toBeNull();
  });

  it("opens the right panel as a page over the message flow", () => {
    stubViewport(360, 800);

    render();

    expect(region("rightPanel").getAttribute("data-shell-overlay")).toBe("true");
    expect(region("rightPanel").style.position).toBe("fixed");

    render({ ...openState, rightPanelMode: "closed" });

    expect(region("rightPanel").hasAttribute("data-shell-overlay")).toBe(false);
    expect(region("rightPanel").style.display).toBe("none");
  });
});

describe("ShellStatusBar", () => {
  const data: ShellStatusBarData = {
    os: "darwin",
    shell: "zsh",
    channels: 2,
    git: { branch: "main", changedFiles: 2, additions: 3, deletions: 1 },
    today: { tokens: 97_475_055, cost: 1.1981 },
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
    expect(text).toContain("WeChat connections: 2");
    expect(text).toContain("Today: 97,475,055 tokens · $1.1981");
    expect(text.indexOf("Active sessions: 2")).toBeLessThan(text.indexOf("WeChat connections: 2"));
  });

  it("spends the same currency on today's cost as on the session cost", () => {
    renderStatusBar();
    const text = container.textContent ?? "";
    const sessionCost = /Cost\s+(\D)/u.exec(text)?.[1];
    const todayCost = /tokens · (\D)/u.exec(text)?.[1];
    expect(sessionCost).toBeDefined();
    expect(todayCost).toBe(sessionCost);
  });

  it("shows an em dash inside today's sentence instead of a fake zero when today has no data", () => {
    renderStatusBar({ ...data, today: null });
    const bar = container.querySelector<HTMLElement>('[data-shell-region="statusBar"]');
    expect([...(bar?.children ?? [])].at(-1)?.textContent).toBe("Today: — tokens · —");
  });

  it("keeps today's reading when the day really is zero", () => {
    renderStatusBar({ ...data, today: { tokens: 0, cost: 0 } });
    const bar = container.querySelector<HTMLElement>('[data-shell-region="statusBar"]');
    expect([...(bar?.children ?? [])].at(-1)?.textContent).toBe("Today: 0 tokens · $0");
  });

  it("translates today's sentence", () => {
    localStorage.setItem("pi-locale", "zh");
    try {
      renderStatusBar();
      expect(container.textContent).toContain("今天 97,475,055 tokens");
    } finally {
      localStorage.removeItem("pi-locale");
    }
  });

  it("lists the running sessions only after the active counter is clicked", () => {
    renderStatusBar();

    expect(activeRows()).toHaveLength(0);

    act(() => {
      container.querySelector<HTMLElement>("[data-shell-active-trigger]")?.click();
    });

    expect(activeRows().map((row) => row.textContent)).toEqual(["Refactor the parserpi-work", "Write the docssite"]);
  });

  it("reports the clicked running session and closes the list", () => {
    const opened: string[] = [];
    renderStatusBar(data, runningSessions, (id) => opened.push(id));

    act(() => {
      container.querySelector<HTMLElement>("[data-shell-active-trigger]")?.click();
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
      container.querySelector<HTMLElement>("[data-shell-active-trigger]")?.click();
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

  it("paints the bar and every reading in the faint text tier", () => {
    renderStatusBar();
    const bar = container.querySelector<HTMLElement>('[data-shell-region="statusBar"]');
    const dim = [...(bar?.querySelectorAll<HTMLElement>("[style]") ?? [])]
      .map((element) => element.getAttribute("style") ?? "")
      .filter((style) => style.includes("--text-dim"));

    expect(bar?.getAttribute("style")).toContain("color: var(--text-faint)");
    expect(dim).toEqual([]);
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

describe("NarrowTopBar", () => {
  const data: ShellStatusBarData = {
    os: "darwin",
    shell: "zsh",
    channels: 2,
    git: { branch: "main", changedFiles: 2, additions: 3, deletions: 1 },
    today: { tokens: 97_475_055, cost: 1.1981 },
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

  interface TopBarCalls {
    sidebar: number;
    settings: number;
    palette: number;
    git: number;
    opened: string[];
  }

  function renderTopBar(
    statusBar: ShellStatusBarData = data,
    sessions: ActiveSessionRow[] = runningSessions,
  ): TopBarCalls {
    const calls: TopBarCalls = { sidebar: 0, settings: 0, palette: 0, git: 0, opened: [] };
    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(NarrowTopBar, {
            title: "Refactor the parser",
            sidebarOpen: false,
            onToggleSidebar: () => {
              calls.sidebar += 1;
            },
            statusBar,
            runningSessions: sessions,
            onOpenGitDiff: () => {
              calls.git += 1;
            },
            onOpenActiveSession: (id: string) => {
              calls.opened.push(id);
            },
            onOpenSettings: () => {
              calls.settings += 1;
            },
            onOpenPalette: () => {
              calls.palette += 1;
            },
          }),
        ),
      );
    });
    return calls;
  }

  function overflowTrigger(): HTMLElement {
    const trigger = container.querySelector<HTMLElement>('[data-narrow-top-bar="overflow"]');
    if (!trigger) throw new Error("missing overflow trigger");
    return trigger;
  }

  function openOverflow(): void {
    act(() => overflowTrigger().click());
  }

  it("shows the current session title between the drawer and the overflow trigger", () => {
    renderTopBar();
    expect(container.textContent).toContain("Refactor the parser");
    expect(container.querySelector('[data-narrow-top-bar="drawer"]')?.getAttribute("aria-label")).toBe("Show sidebar");
    expect(overflowTrigger().getAttribute("aria-label")).toBe("Session menu");
    expect(document.body.textContent).not.toContain("Today:");
  });

  it("reports the drawer toggle", () => {
    const calls = renderTopBar();
    act(() => {
      container.querySelector<HTMLElement>('[data-narrow-top-bar="drawer"]')?.click();
    });
    expect(calls.sidebar).toBe(1);
  });

  it("moves the status bar readings into the overflow menu", () => {
    renderTopBar();
    openOverflow();
    const text = document.body.textContent ?? "";
    expect(text).toContain("darwin : zsh");
    expect(text).toContain("main");
    expect(text).toContain("+3");
    expect(text).toContain("-1");
    expect(text).toContain("Active sessions: 2");
    expect(text).toContain("WeChat connections: 2");
    expect(text).toContain("Today: 97,475,055 tokens · $1.1981");
    expect(text).toContain("In 1.5k");
    expect(text).toContain("Out 420");
    expect(text).toContain("Total 1.9k");
    expect(text).toContain("Cache 25%");
  });

  it("keeps today's sentence in the overflow menu when the day has no data", () => {
    renderTopBar({ ...data, today: null });
    openOverflow();
    expect(document.body.textContent).toContain("Today: — tokens · —");
  });

  it("opens settings and the command palette from the overflow menu", () => {
    const calls = renderTopBar();
    openOverflow();
    act(() => {
      document.querySelector<HTMLElement>('[data-narrow-overflow-entry="settings"]')?.click();
    });
    openOverflow();
    act(() => {
      document.querySelector<HTMLElement>('[data-narrow-overflow-entry="palette"]')?.click();
    });
    expect(calls.settings).toBe(1);
    expect(calls.palette).toBe(1);
  });

  it("lists the running sessions and reports the one that was picked", () => {
    const calls = renderTopBar();
    openOverflow();
    const rows = [...document.body.querySelectorAll<HTMLElement>("[data-active-session]")];
    expect(rows.map((row) => row.getAttribute("data-active-session"))).toEqual(["s1", "s2"]);
    act(() => rows[1]?.click());
    expect(calls.opened).toEqual(["s2"]);
  });

  it("leaves out the git row when the workspace is not a repository", () => {
    renderTopBar({ ...data, git: { branch: null, changedFiles: 0, additions: 0, deletions: 0 } });
    openOverflow();
    expect(document.body.querySelector('[data-narrow-overflow-entry="gitDiff"]')).toBeNull();
  });
});

describe("NarrowBottomBar", () => {
  function renderBottomBar(panelOpenCount = 2, panelMode: PanelMode = "closed") {
    const calls = { panel: 0, terminal: 0 };
    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(NarrowBottomBar, {
            panelOpenCount,
            panelMode,
            onTogglePanel: () => {
              calls.panel += 1;
            },
            terminalOpen: false,
            onToggleTerminal: () => {
              calls.terminal += 1;
            },
          }),
        ),
      );
    });
    return calls;
  }

  function barButton(name: string): HTMLElement | null {
    return container.querySelector<HTMLElement>(`[data-narrow-bottom-bar="${name}"]`);
  }

  it("offers the panel and the terminal entry", () => {
    renderBottomBar();
    expect(barButton("panel")?.getAttribute("aria-label")).toBe("Show panel");
    expect(barButton("terminal")?.getAttribute("aria-label")).toBe("Terminal");
  });

  it("reports the entry that was used", () => {
    const calls = renderBottomBar();
    act(() => barButton("panel")?.click());
    act(() => barButton("terminal")?.click());
    expect(calls).toEqual({ panel: 1, terminal: 1 });
  });

  it("names the open panel entry by what it does next", () => {
    renderBottomBar(2, "normal");
    expect(barButton("panel")?.getAttribute("aria-label")).toBe("Hide panel");
    expect(barButton("panel")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("stays inert while no panel has ever been opened", () => {
    renderBottomBar(0);
    expect(barButton("panel")?.hasAttribute("disabled")).toBe(true);
  });

  it("carries the voice entry while the composer hands its microphone over", () => {
    renderBottomBar();
    expect(barButton("voice")).toBeNull();

    const onToggle = vi.fn();
    act(() => {
      setVoiceInputEntry({
        phase: "recording",
        elapsedMs: 3000,
        level: 0.4,
        disabled: false,
        onToggle,
      });
    });
    renderBottomBar();

    const voiceButton = barButton("voice")?.querySelector("button") ?? null;
    expect(voiceButton?.getAttribute("aria-label")).toBe("Finish voice input");
    expect(container.textContent).toContain("00:03");

    act(() => voiceButton?.click());
    expect(onToggle).toHaveBeenCalledTimes(1);

    act(() => setVoiceInputEntry(null));
  });
});
