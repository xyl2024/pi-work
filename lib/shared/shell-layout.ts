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
  sidebarMinWidth: number;
  sidebarMaxWidth: number;
  rightPanelRatio: number;
  rightPanelMinWidth: number;
  rightPanelMaxWidth: number;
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
  narrowMediaQuery: string;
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

export const SHELL_NARROW_MAX_WIDTH = 768;
export const SHELL_NARROW_COARSE_MAX_HEIGHT = 560;
export const SHELL_TERMINAL_VIEWPORT_HEADROOM = 60;

export const SHELL_NARROW_MEDIA = `(max-width: ${SHELL_NARROW_MAX_WIDTH - 1}px), (pointer: coarse) and (max-height: ${SHELL_NARROW_COARSE_MAX_HEIGHT - 1}px)`;

export const SHELL_DESKTOP_MEDIA = `(min-width: ${SHELL_NARROW_MAX_WIDTH}px) and (pointer: fine), (min-width: ${SHELL_NARROW_MAX_WIDTH}px) and (min-height: ${SHELL_NARROW_COARSE_MAX_HEIGHT}px)`;

export type ShellLayoutMode = "wide" | "narrow";

export interface ShellLayoutModeInput {
  viewportWidth: number;
  viewportHeight: number;
  coarsePointer: boolean;
}

export function resolveShellLayoutMode(input: ShellLayoutModeInput): ShellLayoutMode {
  if (input.viewportWidth < SHELL_NARROW_MAX_WIDTH) return "narrow";
  if (input.coarsePointer && input.viewportHeight < SHELL_NARROW_COARSE_MAX_HEIGHT) return "narrow";
  return "wide";
}

export function sidebarInitiallyOpen(openByDefault: boolean, narrow: boolean): boolean {
  return narrow ? false : openByDefault;
}

export const SHELL_LAYOUT_SIZES: ShellLayoutSizes = {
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
  narrowMediaQuery: `(max-width: ${SHELL_NARROW_MAX_WIDTH - 1}px)`,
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

function clampWidth(min: number, ratio: number, max: number): string {
  return `clamp(${min}px, ${percent(ratio)}, ${max}px)`;
}

export function sidebarWidth(layout: ShellLayout, state: ShellLayoutState): string | number {
  if (!state.sidebarOpen) return 0;
  const { sidebarMinWidth, sidebarRatio, sidebarMaxWidth } = layout.sizes;
  return clampWidth(sidebarMinWidth, sidebarRatio, sidebarMaxWidth);
}

export function rightPanelWidth(layout: ShellLayout, state: ShellLayoutState): string | number {
  if (state.rightPanelMode === "closed") return 0;
  const { rightPanelMinWidth, rightPanelRatio, rightPanelMaxWidth } = layout.sizes;
  return clampWidth(rightPanelMinWidth, rightPanelRatio, rightPanelMaxWidth);
}

export function terminalMaxHeight(sizes: ShellLayoutSizes, viewportHeight: number): number {
  return Math.max(sizes.minTerminalHeight, viewportHeight - SHELL_TERMINAL_VIEWPORT_HEADROOM - sizes.minChatHeight);
}

export function clampTerminalHeight(sizes: ShellLayoutSizes, height: number, viewportHeight: number): number {
  return Math.min(Math.max(height, sizes.minTerminalHeight), terminalMaxHeight(sizes, viewportHeight));
}

export const SHELL_TERMINAL_NARROW_HALF_BASIS = "50%";

export interface TerminalRegionBox {
  flexGrow: number;
  flexShrink: number;
  flexBasis: number | string;
}

export function terminalRegionBox(
  state: Pick<ShellLayoutState, "terminalOpen" | "terminalFullscreen" | "terminalHeight">,
  narrow: boolean,
): TerminalRegionBox {
  if (!state.terminalOpen) return { flexGrow: 0, flexShrink: 0, flexBasis: 0 };
  if (state.terminalFullscreen) return { flexGrow: 1, flexShrink: 1, flexBasis: 0 };
  if (narrow) return { flexGrow: 0, flexShrink: 0, flexBasis: SHELL_TERMINAL_NARROW_HALF_BASIS };
  return { flexGrow: 0, flexShrink: 0, flexBasis: state.terminalHeight };
}

export function resolveTerminalHeight(sizes: ShellLayoutSizes, stored: string | null, viewportHeight: number): number {
  const value = Number(stored);
  if (!Number.isFinite(value) || value < sizes.minTerminalHeight || value > terminalMaxHeight(sizes, viewportHeight)) {
    return sizes.defaultTerminalHeight;
  }
  return value;
}
