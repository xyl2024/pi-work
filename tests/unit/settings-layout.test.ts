// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "@/components/settings/registry";
import { resolveSettingsLayout } from "@/lib/shared/settings-layout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function render(narrow: boolean): void {
  act(() => {
    root.render(
      createElement(SettingsShell, {
        layout: resolveSettingsLayout(narrow),
        activeSectionId: "appearance",
        onSelectSection: () => {},
        onClose: () => {},
        isDirty: () => false,
      },
      createElement("div", { "data-page": "" }, "page")),
    );
  });
}

function panel(): HTMLElement {
  const element = container.querySelector<HTMLElement>("[data-settings-layout]");
  if (!element) throw new Error("settings panel missing");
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

describe("settings layout decision", () => {
  it("opens as a page with a section switcher on narrow screens", () => {
    expect(resolveSettingsLayout(true)).toEqual({ stage: "page", nav: "switcher" });
  });

  it("keeps the floating window with its rail elsewhere", () => {
    expect(resolveSettingsLayout(false)).toEqual({ stage: "window", nav: "rail" });
  });
});

describe("settings shell on narrow screens", () => {
  it("renders the page form with one scrolling column", () => {
    render(true);

    expect(panel().getAttribute("data-settings-layout")).toBe("page");
    expect(railNav()).toBeNull();
    expect(scrollRegions()).toHaveLength(1);
    expect(container.querySelector("[data-page]")).not.toBeNull();
  });

  it("switches sections from a switcher that lists every section", () => {
    render(true);

    const switcher = sectionSwitcher();
    expect(switcher).not.toBeNull();
    expect(switcher?.getAttribute("aria-label")).toBe("Settings sections");
    expect(Array.from(switcher?.options ?? []).map((option) => option.value)).toEqual(
      SETTINGS_SECTIONS.map((section) => section.id),
    );
    expect(switcher?.value).toBe("appearance");
  });
});

describe("settings shell on desktop", () => {
  it("keeps the floating window with the rail navigation", () => {
    render(false);

    expect(panel().getAttribute("data-settings-layout")).toBe("window");
    expect(railNav()).not.toBeNull();
    expect(sectionSwitcher()).toBeNull();
    expect(container.querySelectorAll("nav button")).toHaveLength(SETTINGS_SECTIONS.length);
  });
});

describe("settings section selection", () => {
  it("reports the picked section", () => {
    const picked: SettingsSectionId[] = [];
    act(() => {
      root.render(
        createElement(SettingsShell, {
          layout: resolveSettingsLayout(true),
          activeSectionId: "appearance",
          onSelectSection: (id: SettingsSectionId) => picked.push(id),
          onClose: () => {},
          isDirty: (id: SettingsSectionId) => id === "profile",
        },
        null),
      );
    });

    const switcher = sectionSwitcher();
    if (!switcher) throw new Error("switcher missing");
    act(() => {
      switcher.value = "compaction";
      switcher.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(picked).toEqual(["compaction"]);
  });
});
