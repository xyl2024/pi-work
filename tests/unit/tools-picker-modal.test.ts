// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { ToolsPickerModal } from "@/components/chat/ToolsPickerModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= () => {};

const TOOLS = [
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
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("session tools picker", () => {
  it("lists codemode from the dynamic catalog and toggles it on", async () => {
    const onToggleTool = vi.fn();
    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(ToolsPickerModal, {
            open: true,
            toolSelection: [],
            availableTools: TOOLS,
            toolsLoading: false,
            toolsError: null,
            onToggleTool,
            onClose: () => undefined,
          }),
        ),
      );
    });

    const row = Array.from(document.body.querySelectorAll("label")).find((label) =>
      label.textContent?.includes("codemode"),
    );
    const input = row?.querySelector<HTMLInputElement>("input[type=checkbox]");
    expect(input).toBeDefined();

    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await act(async () => {
      input?.click();
    });

    expect(onToggleTool).toHaveBeenCalledWith(["codemode"]);
  });

  it("lists tool_search from the dynamic catalog and toggles it on", async () => {
    const onToggleTool = vi.fn();
    act(() => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(ToolsPickerModal, {
            open: true,
            toolSelection: [],
            availableTools: TOOLS,
            toolsLoading: false,
            toolsError: null,
            onToggleTool,
            onClose: () => undefined,
          }),
        ),
      );
    });

    const row = Array.from(document.body.querySelectorAll("label")).find((label) =>
      label.textContent?.includes("tool_search"),
    );
    const input = row?.querySelector<HTMLInputElement>("input[type=checkbox]");
    expect(input).toBeDefined();

    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await act(async () => {
      input?.click();
    });

    expect(onToggleTool).toHaveBeenCalledWith(["tool_search"]);
  });
});
