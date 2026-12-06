// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BlockView } from "@/components/chat/message-view/blocks";
import { I18nProvider } from "@/hooks/useI18n";
import type { ToolCallContent, ToolResultMessage } from "@/lib/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const PROGRAM = [
  "root = Stack([title, actions])",
  'title = TextContent("Deploy summary")',
  'actions = Buttons([Button("Deploy to staging")])',
].join("\n");

function uiCall(input: Record<string, unknown>): ToolCallContent {
  return {
    type: "toolCall",
    toolCallId: "call-1",
    toolName: "pi-work_ui",
    input,
  } as unknown as ToolCallContent;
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

async function settle(): Promise<void> {
  for (let tick = 0; tick < 100; tick += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    if (container.querySelector("[data-openui-card]") !== null && container.textContent.replace("</>", "").trim() !== "") break;
  }
}

async function mount(block: ToolCallContent, streaming = false): Promise<void> {
  const toolResults = streaming
    ? undefined
    : new Map([
        [
          block.toolCallId,
          {
            role: "toolResult",
            toolCallId: block.toolCallId,
            toolName: block.toolName,
            content: [{ type: "text", text: "rendered" }],
            details: { ok: true },
          } as ToolResultMessage,
        ],
      ]);
  await act(async () => {
    root.render(createElement(I18nProvider, null, createElement(BlockView, { block, toolResults })));
  });
  await settle();
}

function click(element: Element): void {
  act(() => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function sourceTrigger(): Element | null {
  return container.querySelector('[aria-label="View source"]');
}

describe("the pi-work_ui render call", () => {
  it("shows the submitted interface instead of a tool row", async () => {
    await mount(uiCall({ action: "render", ui: PROGRAM }));

    expect(container.textContent).toContain("Deploy summary");
    expect(container.textContent).toContain("Deploy to staging");
    expect(container.textContent).not.toContain("pi-work_ui");
  });

  it("keeps a plain tool row for the other actions", async () => {
    await mount(uiCall({ action: "list" }));

    expect(container.textContent).not.toContain("Deploy summary");
    expect(container.textContent).toContain("pi-work_ui");
  });

  it("keeps a plain tool row for a call that is not the ui tool", async () => {
    await mount({
      type: "toolCall",
      toolCallId: "call-2",
      toolName: "bash",
      input: { action: "render", ui: PROGRAM },
    } as unknown as ToolCallContent);

    expect(container.textContent).not.toContain("Deploy summary");
  });
});

describe("the interface card", () => {
  it("holds a skeleton while a streaming program has nothing to draw yet", async () => {
    await mount(uiCall({ action: "render", ui: "" }), true);

    expect(container.querySelector('[data-openui-card-state="skeleton"]')).not.toBeNull();
  });

  it("replaces the skeleton with one line when a program cannot be drawn", async () => {
    await mount(uiCall({ action: "render", ui: "root = Nope([1])" }));

    expect(container.textContent).toContain("This card could not be displayed");
    expect(container.textContent).not.toContain("Unknown component");
    expect(container.querySelector('[data-openui-card-state="skeleton"]')).toBeNull();
  });

  it("keeps a streaming program on the skeleton instead of the failure line", async () => {
    await mount(uiCall({ action: "render", ui: "root = Nope([1])" }), true);

    expect(container.querySelector('[data-openui-card-state="skeleton"]')).not.toBeNull();
    expect(container.textContent).not.toContain("This card could not be displayed");
  });
});

describe("the interface card source", () => {
  it("keeps the submitted program out of sight until asked for", async () => {
    await mount(uiCall({ action: "render", ui: PROGRAM }));

    expect(container.textContent).toContain("Deploy summary");
    expect(container.textContent).not.toContain("root = Stack");
    expect(sourceTrigger()).not.toBeNull();
  });

  it("shows the submitted program once the source entry is opened", async () => {
    await mount(uiCall({ action: "render", ui: PROGRAM }));
    const trigger = sourceTrigger();
    if (!trigger) throw new Error("source entry should be there");

    click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("root = Stack([title, actions])");

    click(trigger);

    expect(container.textContent).not.toContain("root = Stack");
  });
});
