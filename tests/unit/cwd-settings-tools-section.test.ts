// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { escapeLayers } from "@/lib/client/escape-layer";
import { ToolsSection } from "@/components/cwd-settings/sections/ToolsSection";

const { toastShow } = vi.hoisted(() => ({ toastShow: vi.fn() }));

vi.mock("@/hooks/useI18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params
        ? Object.entries(params).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), key)
        : key,
  }),
}));

vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ show: toastShow, dismiss: () => {} }),
}));

interface PutCall {
  cwd: string;
  selection: unknown;
}

const BASE_TOOLS = [
  { name: "bash", description: "run shell commands" },
  { name: "read", description: "read a file" },
  { name: "canvas", description: null },
];

let tools = BASE_TOOLS;
let storedSelection: unknown = [];
let catalogOk = true;
let putOk = true;
let puts: PutCall[] = [];

function response(ok: boolean, body: unknown): Response {
  return { ok, json: async () => body } as unknown as Response;
}

function installFetch() {
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/agent/tools")) {
      return Promise.resolve(
        catalogOk ? response(true, { success: true, data: { available: tools } }) : response(false, {}),
      );
    }
    if (url.startsWith("/api/cwd-tools?cwd=")) {
      return Promise.resolve(response(true, { cwd: "cwd", selection: storedSelection }));
    }
    if (url === "/api/cwd-tools" && init?.method === "PUT") {
      if (!putOk) return Promise.resolve(response(false, {}));
      const body = JSON.parse(String(init.body)) as PutCall;
      puts.push({ cwd: body.cwd, selection: body.selection });
      return Promise.resolve(response(true, { cwd: body.cwd, selection: body.selection }));
    }
    return Promise.resolve(response(false, {}));
  });
}

const errors: unknown[] = [];

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container, {
    onUncaughtError: (error: unknown) => {
      errors.push(error);
    },
  });
  act(() => {
    root.render(createElement(ToolsSection, { cwd: "/tmp/cwd" }));
  });
  return { container, root };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function checkboxes(container: HTMLElement): HTMLInputElement[] {
  return Array.from(container.querySelectorAll<HTMLInputElement>("input[type=checkbox]"));
}

function searchInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>("input:not([type=checkbox])");
  if (!input) throw new Error("search input not found");
  return input;
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === text,
  );
  if (!button) throw new Error(`button not found: ${text}`);
  return button;
}

async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
  });
}

async function type(element: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function pressKey(element: HTMLElement, key: string) {
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

function cleanup(container: HTMLElement, root: Root) {
  act(() => root.unmount());
  container.remove();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  tools = BASE_TOOLS;
  storedSelection = [];
  catalogOk = true;
  putOk = true;
  puts = [];
  toastShow.mockClear();
  errors.length = 0;
  installFetch();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("cwd settings tools section", () => {
  it("lists every tool of the catalog", async () => {
    const { container, root } = render();
    await flush();

    expect(container.textContent).toContain("bash");
    expect(container.textContent).toContain("read");
    expect(container.textContent).toContain("canvas");
    expect(checkboxes(container)).toHaveLength(3);

    cleanup(container, root);
  });

  it("marks the stored selection as checked", async () => {
    storedSelection = ["read"];
    const { container, root } = render();
    await flush();

    const rows = checkboxes(container);
    expect(rows[0].checked).toBe(false);
    expect(rows[1].checked).toBe(true);

    cleanup(container, root);
  });

  it("offers an error message with a retry when the tool catalog fails", async () => {
    catalogOk = false;
    const { container, root } = render();
    await flush();

    expect(container.textContent).toContain("Failed to load tools");

    catalogOk = true;
    await click(buttonByText(container, "Retry"));
    await flush();

    expect(container.textContent).toContain("bash");

    cleanup(container, root);
  });

  it("offers a retry when the catalog is empty", async () => {
    tools = [];
    const { container, root } = render();
    await flush();

    expect(container.textContent).toContain("No tools available");

    tools = BASE_TOOLS;
    await click(buttonByText(container, "Retry"));
    await flush();

    expect(container.textContent).toContain("bash");

    cleanup(container, root);
  });

  it("offers codemode from the dynamic catalog and saves it checked", async () => {
    tools = [...BASE_TOOLS, { name: "codemode", description: "Run JavaScript that calls other tools" }];
    const { container, root } = render();
    await flush();

    expect(container.textContent).toContain("codemode");
    vi.useFakeTimers();
    await click(checkboxes(container)[3]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(puts).toEqual([{ cwd: "/tmp/cwd", selection: ["codemode"] }]);

    cleanup(container, root);
  });

  it("offers tool_search from the dynamic catalog and saves it checked", async () => {
    tools = [...BASE_TOOLS, { name: "tool_search", description: "Search for tools that are not loaded yet" }];
    const { container, root } = render();
    await flush();

    expect(container.textContent).toContain("tool_search");
    vi.useFakeTimers();
    await click(checkboxes(container)[3]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(puts).toEqual([{ cwd: "/tmp/cwd", selection: ["tool_search"] }]);

    cleanup(container, root);
  });

  it("writes a burst of toggles once and announces the change", async () => {
    const events: string[] = [];
    const onChange = (event: Event) => {
      events.push((event as CustomEvent<{ cwd: string }>).detail.cwd);
    };
    window.addEventListener("cwd-tools-changed", onChange);
    const { container, root } = render();
    await flush();

    vi.useFakeTimers();
    const rows = checkboxes(container);
    await click(rows[0]);
    await click(rows[1]);
    expect(puts).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(puts).toEqual([{ cwd: "/tmp/cwd", selection: ["bash", "read"] }]);
    expect(events).toEqual(["/tmp/cwd"]);
    window.removeEventListener("cwd-tools-changed", onChange);

    cleanup(container, root);
  });

  it("rolls back and reports a failed write", async () => {
    putOk = false;
    const { container, root } = render();
    await flush();

    vi.useFakeTimers();
    await click(checkboxes(container)[0]);
    expect(checkboxes(container)[0].checked).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(checkboxes(container)[0].checked).toBe(false);
    expect(toastShow).toHaveBeenCalledWith(expect.objectContaining({ kind: "error" }));
    expect(errors).toEqual([]);

    cleanup(container, root);
  });

  it("filters rows by search and clears the query on Escape without closing the panel", async () => {
    const { container, root } = render();
    await flush();

    const release = escapeLayers.push("cwdSettings");
    const input = searchInput(container);
    await act(async () => {
      input.focus();
    });
    await type(input, "read");
    expect(container.textContent).not.toContain("canvas");
    expect(escapeLayers.active()).toBe("cwd-tool-search");

    await pressKey(input, "Escape");

    expect(input.value).toBe("");
    expect(container.textContent).toContain("canvas");
    expect(escapeLayers.active()).toBe("cwdSettings");
    release();

    cleanup(container, root);
  });

  it("moves the row focus only from the search box", async () => {
    const { container, root } = render();
    await flush();

    await pressKey(document.body, "ArrowDown");
    expect(container.querySelectorAll("[data-focused=true]")).toHaveLength(0);

    const input = searchInput(container);
    await pressKey(input, "ArrowDown");
    const focused = container.querySelectorAll("[data-focused=true]");
    expect(focused).toHaveLength(1);
    expect(focused[0].textContent).toContain("bash");

    cleanup(container, root);
  });
});
