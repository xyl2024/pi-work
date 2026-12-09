export type PanelStage = "window" | "page";

export type PanelSectionNav = "rail" | "switcher";

export interface PanelLayout {
  stage: PanelStage;
  nav: PanelSectionNav;
}

export function resolvePanelLayout(narrow: boolean): PanelLayout {
  return narrow ? { stage: "page", nav: "switcher" } : { stage: "window", nav: "rail" };
}
