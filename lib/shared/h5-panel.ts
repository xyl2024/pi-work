import { H5_PANEL_KINDS, type H5PanelKind } from "./h5-surface";
import {
  PANEL_BUTTON_ID_BY_KIND,
  PANEL_TAB_SPEC_BY_KIND,
  type PanelTabKind,
  type RightBarButtonId,
} from "./panelTabs";
import type { RightSideBarConfig } from "./right-bar";

export interface H5PanelAccess {
  panelKinds: H5PanelKind[];
  buttonIds: RightBarButtonId[];
}

const BUTTON_BY_PANEL_KIND: Record<H5PanelKind, RightBarButtonId | null> = {
  file: null,
  gitDiff: PANEL_BUTTON_ID_BY_KIND.gitDiff,
};

const ALL_BUTTON_IDS: readonly RightBarButtonId[] = Object.keys(
  PANEL_TAB_SPEC_BY_KIND,
) as RightBarButtonId[];

function whitelisted(panelKinds: readonly string[]): H5PanelKind[] {
  return H5_PANEL_KINDS.filter((kind) => panelKinds.includes(kind));
}

export function h5PanelAccess(panelKinds: readonly H5PanelKind[]): H5PanelAccess {
  const kinds = whitelisted(panelKinds);
  const buttonIds = kinds
    .map((kind) => BUTTON_BY_PANEL_KIND[kind])
    .filter((id): id is RightBarButtonId => id !== null);
  return { panelKinds: kinds, buttonIds };
}

export function h5PanelOpenable(
  panelKinds: readonly H5PanelKind[],
  kind: PanelTabKind,
): boolean {
  return whitelisted(panelKinds).includes(kind as H5PanelKind);
}

export function h5RightBarConfig(access: H5PanelAccess): RightSideBarConfig {
  const allowed = new Set<string>(access.buttonIds);
  const config: Record<string, boolean | readonly RightBarButtonId[]> = {
    order: [...access.buttonIds],
  };
  for (const id of ALL_BUTTON_IDS) config[id] = allowed.has(id);
  return config;
}
