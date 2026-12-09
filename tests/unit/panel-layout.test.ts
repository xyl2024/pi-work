// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  SettingsShell,
  type PanelGroupSpec,
} from "@/components/settings/SettingsShell";
import {
  SETTINGS_GROUPS,
  sectionsForGroup,
  type SettingsSectionId,
} from "@/components/settings/registry";
import { panelTitleId } from "@/lib/shared/panel-title-id";
import { resolvePanelLayout } from "@/lib/shared/panel-layout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FakeSectionId = "overview" | "tools" | "memory";

const FAKE_GROUPS: readonly PanelGroupSpec<FakeSectionId>[] = [
  {
    id: "browse",
    labelKey: "Browse",
    sections: [
      { id: "overview", labelKey: "Overview", icon: "user" },
      { id: "tools", labelKey: "Tools", icon: "puzzle" },
    ],
  },
  {
    id: "manage",
    labelKey: "Manage",
    sections: [{ id: "memory", labelKey: "Memory", icon: "gear" }],
  },
];

const SETTINGS_PANEL_GROUPS: readonly PanelGroupSpec<SettingsSectionId>[] = SETTINGS_GROUPS.map(
  (group) => ({
    id: group.id,
    labelKey: group.labelKey,
    sections: sectionsForGroup(group.id),
  }),
);

interface RegistryCase {
  name: string;
  groups: readonly PanelGroupSpec<string>[];
  active: string;
  dirty: string;
}

const CASES: RegistryCase[] = [
  { name: "a fake registry", groups: FAKE_GROUPS, active: "tools", dirty: "memory" },
  {
    name: "the settings registry",
    groups: SETTINGS_PANEL_GROUPS,
    active: "appearance",
    dirty: "profile",
  },
];

function sectionIds(groups: readonly PanelGroupSpec<string>[]): string[] {
  return groups.flatMap((group) => group.sections.map((section) => section.id));
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

interface RenderOptions {
  railTitleKey?: string;
  navLabelKey?: string;
  onSelectSection?: (id: string) => void;
}

function render(registry: RegistryCase, narrow: boolean, options: RenderOptions = {}): void {
  act(() => {
    root.render(
      createElement(
        SettingsShell,
        {
          layout: resolvePanelLayout(narrow),
          groups: registry.groups,
          activeSectionId: registry.active,
          onSelectSection: options.onSelectSection ?? (() => {}),
          onClose: () => {},
          isDirty: (id: string) => id === registry.dirty,
          titleIdOf: panelTitleId,
          railTitleKey: options.railTitleKey,
          navLabelKey: options.navLabelKey,
        },
        createElement("div", { "data-page": "" }, "page"),
      ),
    );
  });
}

function panel(): HTMLElement {
  const element = container.querySelector<HTMLElement>("[data-settings-layout]");
  if (!element) throw new Error("panel missing");
  return element;
}

function sectionSwitcher(): HTMLSelectElement | null {
  return container.querySelector<HTMLSelectElement>("select");
}

function railNav(): HTMLElement | null {
  return container.querySelector<HTMLElement>("nav");
}

function scrollRegions(): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>("[data-scroll-wide]"));
}

function railButtons(): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>("nav button"));
}

function pageTitle(): HTMLElement {
  const heading = container.querySelector<HTMLElement>("h2");
  if (!heading) throw new Error("page title missing");
  return heading;
}

describe("panel layout decision", () => {
  it("opens as a page with a section switcher on narrow screens", () => {
    expect(resolvePanelLayout(true)).toEqual({ stage: "page", nav: "switcher" });
  });

  it("keeps the floating window with its rail elsewhere", () => {
    expect(resolvePanelLayout(false)).toEqual({ stage: "window", nav: "rail" });
  });
});

describe.each(CASES)("panel shell rendering with $name", (registry) => {
  it("renders the page form with one scrolling column on narrow screens", () => {
    render(registry, true);

    expect(panel().getAttribute("data-settings-layout")).toBe("page");
    expect(railNav()).toBeNull();
    expect(scrollRegions()).toHaveLength(1);
    expect(container.querySelector("[data-page]")).not.toBeNull();
  });

  it("switches sections from a switcher that lists every section in registry order", () => {
    render(registry, true);

    const switcher = sectionSwitcher();
    if (!switcher) throw new Error("switcher missing");
    expect(switcher.getAttribute("aria-label")).toBe("Settings sections");
    expect(Array.from(switcher.options).map((option) => option.value)).toEqual(sectionIds(registry.groups));
    expect(switcher.value).toBe(registry.active);
  });

  it("marks exactly the dirty section in the switcher", () => {
    render(registry, true);

    const switcher = sectionSwitcher();
    if (!switcher) throw new Error("switcher missing");
    const dirtyOptions = Array.from(switcher.options)
      .filter((option) => option.text.endsWith(" •"))
      .map((option) => option.value);
    expect(dirtyOptions).toEqual([registry.dirty]);
  });

  it("titles the page after the active section and links it to that section", () => {
    render(registry, true);

    const heading = pageTitle();
    expect(heading.textContent).toBe(
      registry.groups.flatMap((group) => group.sections).find((section) => section.id === registry.active)
        ?.labelKey,
    );
    expect(heading.id).toBe(panelTitleId(registry.active));
  });

  it("keeps the floating window with one rail entry per section in registry order", () => {
    render(registry, false);

    expect(panel().getAttribute("data-settings-layout")).toBe("window");
    expect(sectionSwitcher()).toBeNull();
    const buttons = railButtons();
    expect(buttons.map((button) => button.textContent)).toEqual(
      registry.groups.flatMap((group) => group.sections.map((section) => section.labelKey)),
    );
    expect(buttons.filter((button) => button.getAttribute("aria-current") === "page")).toHaveLength(1);
  });

  it("reports the picked section", () => {
    const picked: string[] = [];
    render(registry, true, { onSelectSection: (id) => picked.push(id) });

    const ids = sectionIds(registry.groups);
    const target = ids[ids.length - 1];
    const switcher = sectionSwitcher();
    if (!switcher) throw new Error("switcher missing");
    act(() => {
      switcher.value = target;
      switcher.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(picked).toEqual([target]);
  });
});

describe("panel shell chrome", () => {
  it("labels the rail and the switcher with the settings wording by default", () => {
    render(CASES[1], false);

    expect(container.textContent).toContain("Settings");
    expect(railNav()?.getAttribute("aria-label")).toBe("Settings sections");
  });

  it("takes the rail title and the switcher label from the caller", () => {
    render(CASES[0], false, { railTitleKey: "Cwd", navLabelKey: "Cwd sections" });
    expect(container.textContent).toContain("Cwd");
    expect(railNav()?.getAttribute("aria-label")).toBe("Cwd sections");

    render(CASES[0], true, { navLabelKey: "Cwd sections" });
    expect(sectionSwitcher()?.getAttribute("aria-label")).toBe("Cwd sections");
  });

  it("groups the rail entries under their group labels", () => {
    render(CASES[0], false);

    const labels = Array.from(container.querySelectorAll(`[class*="groupLabel"]`)).map(
      (element) => element.textContent,
    );
    expect(labels).toEqual(["Browse", "Manage"]);
  });
});
