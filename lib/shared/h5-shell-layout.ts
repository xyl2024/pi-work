import type {
  H5Action,
  H5PanelKind,
  H5Region,
  H5StatusBarItem,
  H5Surface,
  H5SurfaceSession,
  H5SurfaceSidebar,
} from "./h5-surface";
import {
  SHELL_DESKTOP_LAYOUT,
  sidebarInitiallyOpen,
  type ShellLayout,
  type ShellRegionId,
} from "./shell-layout";

export const H5_NARROW_MAX_WIDTH = 640;

export const H5_NARROW_MEDIA = `(max-width: ${H5_NARROW_MAX_WIDTH}px)`;

const SHELL_REGION_BY_H5_REGION: Record<H5Region, ShellRegionId> = {
  sidebar: "sidebar",
  conversation: "chat",
  mainView: "mainView",
  rightPanel: "rightPanel",
  statusBar: "statusBar",
  edgeRail: "rightBar",
};

const STATUS_BAR_ITEM_ORDER: readonly H5StatusBarItem[] = ["machine", "git", "usage"];

export interface H5ShellConfig {
  layout: ShellLayout;
  sidebar: H5SurfaceSidebar;
  panelKinds: H5PanelKind[];
  statusBarItems: H5StatusBarItem[];
  actions: Record<H5Action, false>;
  session: H5SurfaceSession;
}

export function deriveH5ShellConfig(surface: H5Surface): H5ShellConfig {
  const regions = new Set(surface.regions.map((region) => SHELL_REGION_BY_H5_REGION[region]));
  return {
    layout: {
      ...SHELL_DESKTOP_LAYOUT,
      regions: SHELL_DESKTOP_LAYOUT.regions
        .filter((region) => regions.has(region.id))
        .map((region) => (region.id === "rightPanel" ? { ...region, collapse: "overlay" } : region)),
    },
    sidebar: { ...surface.sidebar, sources: [...surface.sidebar.sources] },
    panelKinds: [...surface.panelKinds],
    statusBarItems: STATUS_BAR_ITEM_ORDER.filter((item) => surface.statusBarItems.includes(item)),
    actions: { ...surface.actions },
    session: {
      ...surface.session,
      allowedModels: surface.session.allowedModels ? [...surface.session.allowedModels] : null,
    },
  };
}

export function h5ShellHasRegion(config: H5ShellConfig, id: ShellRegionId): boolean {
  return config.layout.regions.some((region) => region.id === id);
}

export function h5ShellSidebarInitiallyOpen(config: H5ShellConfig, narrow: boolean): boolean {
  return sidebarInitiallyOpen(config.layout.sidebarOpenByDefault, narrow);
}

export function h5ActionEnabled(config: H5ShellConfig, action: H5Action): false {
  return config.actions[action];
}
