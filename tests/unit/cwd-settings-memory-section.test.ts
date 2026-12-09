// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";
import { MemorySection, GLOBAL_MEMORY_REFRESH_MS } from "@/components/cwd-settings/sections/MemorySection";
import {
  closeCwdSettingsPanel,
  openCwdSettingsPanel,
} from "@/lib/client/cwd-settings-panel-opener";
import { setSettings } from "@/hooks/settingsStore";
import type { PiWorkConfig } from "@/lib/shared/config-types";
import type { Workspace } from "@/lib/shared/types";

const CWD = "/work/project";

interface MemoryCwdPayload {
  cwd: string;
  enabled: boolean;
  globalEnabled: boolean;
}

let memoryPayload: MemoryCwdPayload;
let globalMemoryEnabled: boolean;
let putCalls: Array<{ cwd: string; enabled: boolean }>;
let putFails: boolean;
let root: Root | null = null;
let container: HTMLDivElement | null = null;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function configWithMemory(enabled: boolean): PiWorkConfig {
  return { memory: { enabled, rhythm: "manual", cron: "0 4 * * 0" } } as unknown as PiWorkConfig;
}

function workspace(): Workspace {
  return {
    cwd: CWD,
    lastUsed: "2024-01-01T00:00:00.000Z",
    totalSessions: 3,
    runningCount: 1,
    firstMessage: "hello",
  };
}

async function mount(): Promise<void> {
  openCwdSettingsPanel(workspace(), "memory");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const tree: ReactNode = createElement(
    I18nProvider,
    null,
    createElement(ToastProvider, null, createElement(MemorySection)),
  );
  await act(async () => {
    root?.render(tree);
  });
  await settle();
}

async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
}

function switchControl(): HTMLButtonElement {
  const element = document.querySelector<HTMLButtonElement>("[role='switch']");
  if (!element) throw new Error("memory switch not rendered");
  return element;
}

async function clickSwitch(): Promise<void> {
  await act(async () => {
    switchControl().dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle();
}

async function passDebounce(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
}

beforeEach(() => {
  memoryPayload = { cwd: CWD, enabled: false, globalEnabled: false };
  globalMemoryEnabled = false;
  putCalls = [];
  putFails = false;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/settings")) {
      return Promise.resolve(json(configWithMemory(globalMemoryEnabled)));
    }
    if (url.startsWith("/api/memory/cwd")) {
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { cwd: string; enabled: boolean };
        putCalls.push(body);
        if (putFails) return Promise.resolve(json({ error: "write failed" }, 500));
        memoryPayload = { cwd: body.cwd, enabled: body.enabled, globalEnabled: globalMemoryEnabled };
        return Promise.resolve(json(memoryPayload));
      }
      return Promise.resolve(json(memoryPayload));
    }
    return Promise.resolve(json({ error: "not found" }, 404));
  });
  vi.useFakeTimers();
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  closeCwdSettingsPanel();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("cwd settings memory section", () => {
  it("disables the switch with a hint while global memory is off", async () => {
    setSettings(configWithMemory(false));
    await mount();

    expect(switchControl().disabled).toBe(true);
    expect(switchControl().getAttribute("aria-checked")).toBe("false");
    expect(document.body.textContent).toContain("Turn memory on in Settings first");
  });

  it("shows the stored project switch when global memory is on", async () => {
    globalMemoryEnabled = true;
    memoryPayload = { cwd: CWD, enabled: true, globalEnabled: true };
    setSettings(configWithMemory(true));
    await mount();

    expect(switchControl().disabled).toBe(false);
    expect(switchControl().getAttribute("aria-checked")).toBe("true");
    expect(document.body.textContent).not.toContain("Turn memory on in Settings first");
  });

  it("treats the project switch as off while global memory is off", async () => {
    memoryPayload = { cwd: CWD, enabled: true, globalEnabled: false };
    setSettings(configWithMemory(false));
    await mount();

    expect(switchControl().getAttribute("aria-checked")).toBe("false");
    expect(switchControl().disabled).toBe(true);
  });

  it("writes the toggle only after the user flips it", async () => {
    globalMemoryEnabled = true;
    memoryPayload = { cwd: CWD, enabled: false, globalEnabled: true };
    setSettings(configWithMemory(true));
    await mount();
    expect(putCalls).toEqual([]);

    await clickSwitch();
    await passDebounce();

    expect(putCalls).toEqual([{ cwd: CWD, enabled: true }]);
    expect(switchControl().getAttribute("aria-checked")).toBe("true");
  });

  it("rolls back and reports when the write fails", async () => {
    globalMemoryEnabled = true;
    memoryPayload = { cwd: CWD, enabled: false, globalEnabled: true };
    setSettings(configWithMemory(true));
    await mount();

    putFails = true;
    await clickSwitch();
    await passDebounce();

    expect(switchControl().getAttribute("aria-checked")).toBe("false");
    expect(document.body.textContent).toContain("Failed to save memory setting");
  });

  it("becomes usable while open once global memory turns on elsewhere", async () => {
    setSettings(configWithMemory(false));
    await mount();
    expect(switchControl().disabled).toBe(true);

    globalMemoryEnabled = true;
    memoryPayload = { cwd: CWD, enabled: true, globalEnabled: true };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(GLOBAL_MEMORY_REFRESH_MS + 1);
    });
    await settle();

    expect(switchControl().disabled).toBe(false);
    expect(switchControl().getAttribute("aria-checked")).toBe("true");
  });
});
