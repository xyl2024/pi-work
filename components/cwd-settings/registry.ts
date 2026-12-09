import type { IconName } from "@/components/ui/icons";

export type CwdSettingsGroupId = "sessions" | "project";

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
  { id: "project", labelKey: "Project" },
];

export const CWD_SETTINGS_SECTIONS: readonly CwdSettingsSectionSpec[] = [
  { id: "sessions", labelKey: "View more sessions", group: "sessions", icon: "conversationTree" },
  { id: "tools", labelKey: "Default tools", group: "project", icon: "tool" },
  { id: "alias", labelKey: "Project alias", group: "project", icon: "edit" },
  { id: "icon", labelKey: "Custom icon", group: "project", icon: "palette" },
  { id: "memory", labelKey: "Memory", group: "project", icon: "sparkle" },
];

export function sectionsForCwdGroup(group: CwdSettingsGroupId): readonly CwdSettingsSectionSpec[] {
  return CWD_SETTINGS_SECTIONS.filter((section) => section.group === group);
}

export const CWD_SETTINGS_SECTION_IDS: readonly CwdSettingsSectionId[] = CWD_SETTINGS_GROUPS.flatMap(
  (group) => sectionsForCwdGroup(group.id).map((section) => section.id),
);

export const DEFAULT_CWD_SETTINGS_SECTION_ID: CwdSettingsSectionId = "sessions";

export function groupForCwdSection(id: CwdSettingsSectionId): CwdSettingsGroupSpec {
  const section = CWD_SETTINGS_SECTIONS.find((item) => item.id === id);
  if (!section) throw new Error(`cwd settings registry: no section ${id}`);
  const group = CWD_SETTINGS_GROUPS.find((item) => item.id === section.group);
  if (!group) throw new Error(`cwd settings registry: section ${id} has no group`);
  return group;
}
