import type { H5Config, ModelRef } from "./h5-config";
import type { PermissionMode } from "./permission-mode";
import type { SessionSourceKind } from "./session-source-marker";

export type H5Region =
  | "sidebar"
  | "conversation"
  | "mainView"
  | "rightPanel"
  | "statusBar"
  | "edgeRail";

export type H5PanelKind = "file" | "gitDiff";

export type H5StatusBarItem = "machine" | "git" | "usage";

export type H5Action =
  | "attachFiles"
  | "voiceInput"
  | "slashMenu"
  | "terminal"
  | "settings"
  | "dragDrop"
  | "writeFiles";

export interface H5SurfaceSidebar {
  sessionScope: "cwd";
  sources: SessionSourceKind[];
  canCreateSession: boolean;
  canRenameSession: boolean;
  canDeleteSession: boolean;
}

export interface H5SurfaceSession {
  permissionMode: PermissionMode;
  allowedModels: ModelRef[] | null;
  thinkingLevel: string | null;
}

export interface H5Surface {
  regions: H5Region[];
  sidebar: H5SurfaceSidebar;
  panelKinds: H5PanelKind[];
  statusBarItems: H5StatusBarItem[];
  actions: Record<H5Action, false>;
  session: H5SurfaceSession;
}

const REGIONS: readonly H5Region[] = [
  "sidebar",
  "conversation",
  "mainView",
  "rightPanel",
  "statusBar",
  "edgeRail",
];

export const H5_PANEL_KINDS: readonly H5PanelKind[] = ["file", "gitDiff"];

const STATUS_BAR_ITEMS: readonly H5StatusBarItem[] = ["machine", "git", "usage"];

const SESSION_SOURCES: readonly SessionSourceKind[] = ["web", "h5"];

const ACTIONS: Readonly<Record<H5Action, false>> = {
  attachFiles: false,
  voiceInput: false,
  slashMenu: false,
  terminal: false,
  settings: false,
  dragDrop: false,
  writeFiles: false,
};

export function deriveH5Surface(config: H5Config): H5Surface {
  return {
    regions: [...REGIONS],
    sidebar: {
      sessionScope: "cwd",
      sources: [...SESSION_SOURCES],
      canCreateSession: true,
      canRenameSession: false,
      canDeleteSession: false,
    },
    panelKinds: [...H5_PANEL_KINDS],
    statusBarItems: [...STATUS_BAR_ITEMS],
    actions: { ...ACTIONS },
    session: {
      permissionMode: config.permissionMode,
      allowedModels: config.allowedModels ? [...config.allowedModels] : null,
      thinkingLevel: config.thinkingLevel,
    },
  };
}
