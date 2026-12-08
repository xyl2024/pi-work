export type SettingsStage = "window" | "page";

export type SettingsSectionNav = "rail" | "switcher";

export interface SettingsLayout {
  stage: SettingsStage;
  nav: SettingsSectionNav;
}

export function resolveSettingsLayout(narrow: boolean): SettingsLayout {
  return narrow ? { stage: "page", nav: "switcher" } : { stage: "window", nav: "rail" };
}
