export interface SidebarSectionSizing {
  grow?: number;
  contentHeight?: number;
}

export const SESSION_ROW_HEIGHT_PX = 28;

export const EXPLORER_CONTENT_HEIGHT_PX = 220;

export const SIDEBAR_SECTION_SIZING: {
  sessions: SidebarSectionSizing;
  explorer: SidebarSectionSizing;
  explorerTakingRemainingSpace: SidebarSectionSizing;
} = {
  sessions: {},
  explorer: { grow: 0, contentHeight: EXPLORER_CONTENT_HEIGHT_PX },
  explorerTakingRemainingSpace: {},
};

export function explorerSizing(sessionsTakingSpace: boolean): SidebarSectionSizing {
  return sessionsTakingSpace ? SIDEBAR_SECTION_SIZING.explorer : SIDEBAR_SECTION_SIZING.explorerTakingRemainingSpace;
}
