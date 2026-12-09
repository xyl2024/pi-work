import type { IconName } from "@/components/ui/icons";

export type CwdSettingsGroupId = "sessions" | "cwd";

export type CwdSettingsSectionId = "sessions" | "tools" | "alias" | "icon" | "memory";

export interface CwdSettingsGroupSpec {
  id: CwdSettingsGroupId;
  labelKey: string;
}

export interface CwdSettingsSectionSpec {
  id: CwdSettingsSectionId;
  labelKey: string;
  group: CwdSettingsGroupId;
  icon: IconName;
}

export const CWD_SETTINGS_GROUPS: readonly CwdSettingsGroupSpec[] = [
  { id: "sessions", labelKey: "Sessions" },
  { id: "cwd", labelKey: "Project" },
];

export const CWD_SETTINGS_SECTIONS: readonly CwdSettingsSectionSpec[] = [
  { id: "sessions", labelKey: "View more sessions", group: "sessions", icon: "conversationTree" },
  { id: "tools", labelKey: "Default tools", group: "cwd", icon: "tool" },
  { id: "alias", labelKey: "Project alias", group: "cwd", icon: "edit" },
  { id: "icon", labelKey: "Custom icon", group: "cwd", icon: "palette" },
  { id: "memory", labelKey: "Memory", group: "cwd", icon: "sparkle" },
];

export function sectionsForCwdGroup(group: CwdSettingsGroupId): readonly CwdSettingsSectionSpec[] {
  return CWD_SETTINGS_SECTIONS.filter((section) => section.group === group);
}

export const CWD_SETTINGS_SECTION_IDS: readonly CwdSettingsSectionId[] = CWD_SETTINGS_GROUPS.flatMap(
  (group) => sectionsForCwdGroup(group.id).map((section) => section.id),
);
