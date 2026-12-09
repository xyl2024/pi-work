import { describe, expect, it } from "vitest";
import { ICONS } from "@/components/ui/icons";
import {
  CWD_SETTINGS_GROUPS,
  CWD_SETTINGS_SECTION_IDS,
  CWD_SETTINGS_SECTIONS,
  sectionsForCwdGroup,
} from "@/components/cwd-settings/registry";
import { CWD_SETTINGS_PAGES } from "@/components/cwd-settings/pages";

describe("cwd settings registry", () => {
  it("has unique group and section ids", () => {
    const groupIds = CWD_SETTINGS_GROUPS.map((group) => group.id);
    const sectionIds = CWD_SETTINGS_SECTIONS.map((section) => section.id);

    expect(new Set(groupIds).size).toBe(groupIds.length);
    expect(new Set(sectionIds).size).toBe(sectionIds.length);
  });

  it("gives every section an existing group", () => {
    for (const section of CWD_SETTINGS_SECTIONS) {
      expect(CWD_SETTINGS_GROUPS.map((group) => group.id)).toContain(section.group);
    }
  });

  it("leaves no group empty", () => {
    for (const group of CWD_SETTINGS_GROUPS) {
      expect(sectionsForCwdGroup(group.id).length).toBeGreaterThan(0);
    }
  });

  it("makes the navigation order equal the render order", () => {
    const renderOrder = CWD_SETTINGS_GROUPS.flatMap((group) =>
      sectionsForCwdGroup(group.id).map((section) => section.id),
    );

    expect([...CWD_SETTINGS_SECTION_IDS]).toEqual(renderOrder);
    expect(renderOrder).toEqual(CWD_SETTINGS_SECTIONS.map((section) => section.id));
  });

  it("splits the sections over the sessions and cwd groups", () => {
    expect(CWD_SETTINGS_GROUPS.map((group) => group.id)).toEqual(["sessions", "cwd"]);
    expect(sectionsForCwdGroup("sessions").map((section) => section.id)).toEqual(["sessions"]);
    expect(sectionsForCwdGroup("cwd").map((section) => section.id)).toEqual([
      "tools",
      "alias",
      "icon",
      "memory",
    ]);
  });

  it("keeps the project word in the group labels but out of the ids", () => {
    expect(CWD_SETTINGS_GROUPS.find((group) => group.id === "cwd")?.labelKey).toBe("Project");
  });

  it("resolves every section icon", () => {
    for (const section of CWD_SETTINGS_SECTIONS) {
      expect(ICONS[section.icon]).toBeDefined();
    }
  });

  it("covers exactly the registry with the page map", () => {
    expect(Object.keys(CWD_SETTINGS_PAGES).sort()).toEqual([...CWD_SETTINGS_SECTION_IDS].sort());
  });

  it("keeps the project word out of the section and group ids", () => {
    for (const section of CWD_SETTINGS_SECTIONS) {
      expect(section.id).not.toContain("project");
      expect(section.group).not.toContain("project");
    }
    for (const group of CWD_SETTINGS_GROUPS) {
      expect(group.id).not.toContain("project");
    }
  });
});
