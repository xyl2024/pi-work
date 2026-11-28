import type { PanelMode } from "./panelTabs";

export const SHELL_REGION_IDS = [
  "sidebar",
  "chat",
  "mainView",
  "terminal",
  "rightPanel",
  "statusBar",
  "rightBar",
] as const;

export type ShellRegionId = (typeof SHELL_REGION_IDS)[number];

export type ShellRegionGroup = "row" | "column" | "footer";

export type ShellRegionCollapse = "inline" | "overlay" | "none";

export interface ShellRegionSpec {
  id: ShellRegionId;
  group: ShellRegionGroup;
  collapse: ShellRegionCollapse;
}

export interface ShellLayoutSizes {
  sidebarRatio: number;
  rightPanelRatio: number;
  minChatHeight: number;
  minTerminalHeight: number;
  defaultTerminalHeight: number;
  statusBarHeight: number;
  statusBarMinHeight: number;
}

export interface ShellLayout {
  regions: ShellRegionSpec[];
  sizes: ShellLayoutSizes;
  terminalHeightStorageKey: string;
  compactMediaQuery: string;
  sidebarOpenByDefault: boolean;
}

export interface ShellLayoutState {
  sidebarOpen: boolean;
  chatCollapsed: boolean;
  mainViewCollapsed: boolean;
  terminalOpen: boolean;
  terminalFullscreen: boolean;
  terminalHeight: number;
  rightPanelMode: PanelMode;
}

export const SHELL_COMPACT_MAX_WIDTH = 640;
export const SHELL_TERMINAL_VIEWPORT_HEADROOM = 60;

export const SHELL_LAYOUT_SIZES: ShellLayoutSizes = {
  sidebarRatio: 0.18,
  rightPanelRatio: 0.32,
  minChatHeight: 240,
  minTerminalHeight: 80,
  defaultTerminalHeight: 200,
  statusBarHeight: 26,
  statusBarMinHeight: 20,
};

export const SHELL_DESKTOP_LAYOUT: ShellLayout = {
  regions: [
    { id: "sidebar", group: "row", collapse: "overlay" },
    { id: "chat", group: "column", collapse: "inline" },
    { id: "mainView", group: "column", collapse: "inline" },
    { id: "terminal", group: "column", collapse: "inline" },
    { id: "rightPanel", group: "row", collapse: "inline" },
    { id: "statusBar", group: "footer", collapse: "none" },
    { id: "rightBar", group: "row", collapse: "none" },
  ],
  sizes: SHELL_LAYOUT_SIZES,
  terminalHeightStorageKey: "pi-terminal-panel-height",
  compactMediaQuery: `(max-width: ${SHELL_COMPACT_MAX_WIDTH}px)`,
  sidebarOpenByDefault: true,
};

export function regionSpec(layout: ShellLayout, id: ShellRegionId): ShellRegionSpec | null {
  return layout.regions.find((region) => region.id === id) ?? null;
}

export function hasRegion(layout: ShellLayout, id: ShellRegionId): boolean {
  return regionSpec(layout, id) !== null;
}

export function regionsInGroup(layout: ShellLayout, group: ShellRegionGroup): ShellRegionSpec[] {
  return layout.regions.filter((region) => region.group === group);
}

export function omitRegions(layout: ShellLayout, ids: readonly ShellRegionId[]): ShellLayout {
  return { ...layout, regions: layout.regions.filter((region) => !ids.includes(region.id)) };
}

function percent(ratio: number): string {
  return `${ratio * 100}%`;
}

export function sidebarWidth(layout: ShellLayout, state: ShellLayoutState): string | number {
  return state.sidebarOpen ? percent(layout.sizes.sidebarRatio) : 0;
}

export function rightPanelWidth(layout: ShellLayout, state: ShellLayoutState): string | number {
  return state.rightPanelMode === "closed" ? 0 : percent(layout.sizes.rightPanelRatio);
}

export function terminalMaxHeight(sizes: ShellLayoutSizes, viewportHeight: number): number {
  return Math.max(
    sizes.minTerminalHeight,
    viewportHeight - SHELL_TERMINAL_VIEWPORT_HEADROOM - sizes.minChatHeight,
  );
}

export function clampTerminalHeight(
  sizes: ShellLayoutSizes,
  height: number,
  viewportHeight: number,
): number {
  return Math.min(Math.max(height, sizes.minTerminalHeight), terminalMaxHeight(sizes, viewportHeight));
}

export function resolveTerminalHeight(
  sizes: ShellLayoutSizes,
  stored: string | null,
  viewportHeight: number,
): number {
  const value = Number(stored);
  if (
    !Number.isFinite(value) ||
    value < sizes.minTerminalHeight ||
    value > terminalMaxHeight(sizes, viewportHeight)
  ) {
    return sizes.defaultTerminalHeight;
  }
  return value;
}
