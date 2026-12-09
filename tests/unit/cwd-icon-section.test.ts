// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";
import { IconSection } from "@/components/cwd-settings/sections/IconSection";
import {
  filterCwdEmoji,
  filterCwdIconNames,
} from "@/components/cwd-settings/sections/icon-search";
import { CWD_EMOJI_OPTIONS } from "@/components/files/cwd-emoji-list";
import { useCwdIcon } from "@/hooks/cwdIconStore";
import { setCwdIcon } from "@/hooks/cwdIconStore";
import {
  closeCwdSettingsPanel,
  openCwdSettingsPanel,
} from "@/lib/client/cwd-settings-panel-opener";
import type { Workspace } from "@/lib/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CWD = "/repo/pi-work";

const workspace: Workspace = {
  cwd: CWD,
  lastUsed: "2025-01-01T00:00:00.000Z",
  totalSessions: 4,
  runningCount: 1,
  firstMessage: "hello",
};

interface IconWrite {
  cwd: string;
  icon: string | null;
}

let container: HTMLDivElement;
let root: Root;
let writes: IconWrite[];
let persistOk: boolean;

function respond(body: unknown, ok = true): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status: ok ? 200 : 500 }));
}

function stubIconApi(): void {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("/api/cwd-icons") && init?.method === "POST") {
      writes.push(JSON.parse(String(init.body)) as IconWrite);
      return persistOk ? respond({ success: true }) : respond({ error: "boom" }, false);
    }
    return respond({});
  });
}

function StoreProbe({ cwd }: { cwd: string }) {
  const icon = useCwdIcon(cwd);
  return createElement("span", { "data-cwd-icon-store": icon ?? "none" });
}

async function render(): Promise<void> {
  await act(async () => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(
          ToastProvider,
          null,
          createElement(IconSection),
          createElement(StoreProbe, { cwd: CWD }),
        ),
      ),
    );
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

function button(label: string): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!found) throw new Error(`no button labeled ${label}`);
  return found;
}

function byText(text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) => item.textContent?.trim() === text,
  );
  if (!found) throw new Error(`no button reading ${text}`);
  return found;
}

function searchBox(placeholder: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`);
  if (!found) throw new Error(`no search box ${placeholder}`);
  return found;
}

function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function storeIcon(): string | null {
  const probe = container.querySelector("[data-cwd-icon-store]");
  const value = probe?.getAttribute("data-cwd-icon-store");
  return value === "none" ? null : (value ?? null);
}

beforeEach(async () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  writes = [];
  persistOk = true;
  stubIconApi();
  await setCwdIcon(CWD, "Folder");
  writes = [];
  openCwdSettingsPanel(workspace, "icon");
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  closeCwdSettingsPanel();
  vi.unstubAllGlobals();
});

describe("cwd icon search", () => {
  it("matches icon names case insensitively", () => {
    expect(filterCwdIconNames(["Folder", "FolderOpen", "Star"], "folder")).toEqual([
      "Folder",
      "FolderOpen",
    ]);
    expect(filterCwdIconNames(["Folder"], "zzz")).toEqual([]);
  });

  it("matches emoji keywords, drops duplicates and keeps a blank query whole", () => {
    const options = [
      { emoji: "🐛", label: "bug debug" },
      { emoji: "🐛", label: "bug again" },
      { emoji: "📁", label: "folder directory" },
    ];

    expect(filterCwdEmoji(options, "debug")).toEqual([{ emoji: "🐛", label: "bug debug" }]);
    expect(filterCwdEmoji(options, "")).toEqual([
      { emoji: "🐛", label: "bug debug" },
      { emoji: "📁", label: "folder directory" },
    ]);
    expect(filterCwdEmoji(CWD_EMOJI_OPTIONS, "zzzz")).toEqual([]);
  });
});

describe("cwd icon section", () => {
  it("shows the current icon and restores the default through the shared store", async () => {
    await render();

    expect(container.textContent).toContain("Folder");
    expect(storeIcon()).toBe("Folder");

    act(() => byText("Restore default icon").click());
    await settle();

    expect(writes).toEqual([{ cwd: CWD, icon: null }]);
    expect(storeIcon()).toBeNull();
    expect(container.textContent).toContain("Default folder icon");
    expect(byText("Restore default icon").disabled).toBe(true);
  });

  it("filters the icon grid and reports an empty result", async () => {
    await render();

    typeInto(searchBox("Search icons..."), "zzzz");
    expect(container.textContent).toContain("No icons match");
    expect(container.querySelectorAll("button[aria-pressed]").length).toBe(0);

    typeInto(searchBox("Search icons..."), "star");
    expect(button("Star")).toBeDefined();
    expect(container.querySelector('button[aria-label="Folder"]')).toBeNull();
  });

  it("switches to emoji and writes the encoded emoji value", async () => {
    await render();

    act(() => byText("Emoji").click());
    typeInto(searchBox("Search emoji..."), "bug");
    act(() => button("bug debug").click());
    await settle();

    expect(writes).toEqual([{ cwd: CWD, icon: "emoji:🐛" }]);
    expect(storeIcon()).toBe("emoji:🐛");
  });

  it("writes a clicked icon immediately and keeps the store in sync", async () => {
    await render();

    act(() => button("Star").click());
    await settle();

    expect(writes).toEqual([{ cwd: CWD, icon: "Star" }]);
    expect(storeIcon()).toBe("Star");
    expect(container.textContent).toContain("Star");
  });

  it("rolls back to the last saved icon and reports the failure", async () => {
    persistOk = false;
    await render();

    act(() => button("Star").click());
    await settle();

    expect(writes).toEqual([{ cwd: CWD, icon: "Star" }]);
    expect(storeIcon()).toBe("Folder");
    expect(container.textContent).toContain("Failed to save the icon");

    persistOk = true;
    act(() => button("Star").click());
    await settle();

    expect(storeIcon()).toBe("Star");
  });
});
