// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { SubagentToolPicker } from "@/components/settings/subagent-config/SubagentToolPicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATALOG = [
  { name: "read", description: "Read a file" },
  { name: "codemode", description: "Run JavaScript that calls other tools" },
  { name: "tool_search", description: "Search for tools that are not loaded yet" },
];

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/default-cwd") return Response.json({ cwd: "/tmp/cwd" });
    if (url === "/api/agent/tools") return Response.json({ success: true, data: { available: CATALOG } });
    throw new Error(`Unexpected request: ${url}`);
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function flush(): Promise<void> {
  for (let tick = 0; tick < 20; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe("subagent tool picker", () => {
  it("lists codemode from the dynamic catalog and toggles it on", async () => {
    const onChange = vi.fn();
    act(() => {
      root.render(createElement(I18nProvider, null, createElement(SubagentToolPicker, { value: [], onChange })));
    });
    await flush();

    expect(container.textContent).toContain("codemode");
    const row = Array.from(container.querySelectorAll("label")).find((label) =>
      label.textContent?.includes("codemode"),
    );
    const input = row?.querySelector<HTMLInputElement>("input[type=checkbox]");
    expect(input).toBeDefined();

    await act(async () => {
      input?.click();
    });

    expect(onChange).toHaveBeenCalledWith(["codemode"]);
  });

  it("lists tool_search from the dynamic catalog and toggles it on", async () => {
    const onChange = vi.fn();
    act(() => {
      root.render(createElement(I18nProvider, null, createElement(SubagentToolPicker, { value: [], onChange })));
    });
    await flush();

    expect(container.textContent).toContain("tool_search");
    const row = Array.from(container.querySelectorAll("label")).find((label) =>
      label.textContent?.includes("tool_search"),
    );
    const input = row?.querySelector<HTMLInputElement>("input[type=checkbox]");
    expect(input).toBeDefined();

    await act(async () => {
      input?.click();
    });

    expect(onChange).toHaveBeenCalledWith(["tool_search"]);
  });
});
