// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BlockView } from "@/components/chat/message-view/blocks";
import { MessageView } from "@/components/chat/MessageView";
import { PiWorkUiReplyProvider, type PiWorkUiReplyHandler } from "@/components/chat/message-view/context";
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
  "root = Stack([summary])",
  "summary = Card([header, note])",
  'header = CardHeader("Deploy summary")',
  'note = TextCallout("info", "All green", "No failed runs")',
].join("\n");

const HISTORY_PROGRAM = [
  "root = Stack([title, actions])",
  'title = TextContent("Deploy summary")',
  'actions = Buttons([Button("Deploy to staging")])',
].join("\n");

const FORM_PROGRAM = [
  "root = Stack([form])",
  'form = Form("booking", buttons, [field])',
  'field = FormControl("Destination", Input("destination"))',
  'buttons = Buttons([Button("Book")])',
].join("\n");

const TIMELINE_PROGRAM = [
  "root = Stack([events])",
  'events = Timeline([TimelineItem("09:12", "Deploy started"), TimelineItem("09:14", "Image built", "Took 2m", "success"), TimelineItem("09:20", "Traffic switched", "", "error")])',
].join("\n");

const IMAGE_PROGRAM = [
  "root = Stack([shot, wide, gallery])",
  'shot = Image("build screenshot", "shots/build.png")',
  'wide = ImageBlock("file:///home/me/proj/out/wide shot.png", "wide")',
  'gallery = ImageGallery([{src: "/home/me/proj/a.png", alt: "a", details: "first"}])',
].join("\n");

function uiCall(input: Record<string, unknown>): ToolCallContent {
  return {
    type: "toolCall",
    toolCallId: "call-1",
    toolName: "pi_work_ui",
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

async function settle(ready?: () => boolean): Promise<void> {
  for (let tick = 0; tick < 100; tick += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const isReady =
      ready ??
      (() =>
        container.querySelector("[data-openui-card]") !== null &&
        container.textContent.replace("</>", "").trim() !== "");
    if (isReady()) break;
  }
}

interface MountOptions {
  isStreaming?: boolean;
  settled?: boolean;
  resultError?: boolean;
  hideCards?: boolean;
  cwd?: string | null;
  reply?: PiWorkUiReplyHandler;
  until?: () => boolean;
}

async function render(block: ToolCallContent, options: MountOptions): Promise<void> {
  const toolResults =
    options.settled || options.resultError
      ? new Map<string, ToolResultMessage>([
          [
            block.toolCallId,
            {
              role: "toolResult",
              toolCallId: block.toolCallId,
              content: [{ type: "text", text: options.resultError ? "Error: unknown component" : "Accepted" }],
              ...(options.resultError ? { isError: true } : {}),
            },
          ],
        ])
      : undefined;
  const view = createElement(BlockView, {
    block,
    isStreaming: options.isStreaming,
    hideCards: options.hideCards,
    cwd: options.cwd,
    toolResults,
  });
  const tree = options.reply ? createElement(PiWorkUiReplyProvider, { value: options.reply }, view) : view;
  await act(async () => {
    root.render(createElement(I18nProvider, null, tree));
  });
  await settle(options.until);
}

async function mount(block: ToolCallContent, options: MountOptions = {}): Promise<void> {
  await render(block, options);
}

function recordingReply(): { filled: string[]; reply: PiWorkUiReplyHandler } {
  const filled: string[] = [];
  return { filled, reply: { send: (text) => filled.push(text), fill: (text) => filled.push(text) } };
}

function clickButton(label: string): void {
  const target = [...container.querySelectorAll("button")].find((button) => button.textContent === label);
  if (!target) throw new Error(`no button labelled ${label}`);
  act(() => {
    target.click();
  });
}

function typeInto(name: string, value: string): void {
  const input = container.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!input) throw new Error(`no input named ${name}`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function sourceTrigger(): Element | null {
  return container.querySelector('[aria-label="View source"]');
}

function openSource(): void {
  const trigger = sourceTrigger();
  if (!trigger) throw new Error("no source entry");
  act(() => {
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

describe("the pi_work_ui render call", () => {
  it("keeps the tool row above the submitted interface", async () => {
    await mount(uiCall({ action: "render", ui: PROGRAM }));

    expect(container.textContent).toContain("Visual reply");
    expect(container.textContent).toContain("Deploy summary");
    expect(container.textContent).toContain("All green");
  });

  it("drops the interface when the cards are drawn outside the folded process", async () => {
    await mount(uiCall({ action: "render", ui: PROGRAM }), { settled: true, hideCards: true });

    expect(container.textContent).toContain("Visual reply");
    expect(container.querySelector("[data-openui-card]")).toBeNull();
    expect(container.textContent).not.toContain("Deploy summary");
  });

  it("draws a timeline with its times, dots and variants", async () => {
    await mount(uiCall({ action: "render", ui: TIMELINE_PROGRAM }));

    const rows = [...container.querySelectorAll(".pi-work-timeline__row")];
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.getAttribute("data-variant"))).toEqual(["neutral", "success", "error"]);
    expect(rows[0].querySelector(".pi-work-timeline__time")?.textContent).toBe("09:12");
    expect(container.textContent).toContain("Deploy started");
    expect(container.textContent).toContain("Took 2m");
  });

  it("loads image sources from the file api, resolving local paths against the cwd", async () => {
    await mount(uiCall({ action: "render", ui: IMAGE_PROGRAM }), { cwd: "/home/me/proj" });

    const sources = [...container.querySelectorAll(".pi-work-card img")].map((img) => img.getAttribute("src"));
    expect(sources).toContain("/api/files/home/me/proj/shots/build.png?type=read");
    expect(sources).toContain("/api/files/home/me/proj/out/wide%20shot.png?type=read");
    expect(sources).toContain("/api/files/home/me/proj/a.png?type=read");
  });

  it("keeps a plain tool row for the other actions", async () => {
    await mount(uiCall({ action: "list" }));

    expect(container.textContent).not.toContain("Deploy summary");
    expect(container.textContent).toContain("Visual reply");
  });

  it("falls back to the tool row when the render was rejected", async () => {
    await mount(uiCall({ action: "render", ui: PROGRAM }), { settled: true, resultError: true });

    expect(container.querySelector("[data-openui-card]")).toBeNull();
    expect(container.textContent).not.toContain("Deploy summary");
    expect(container.textContent).toContain("Visual reply");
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

describe("the card lane", () => {
  it("draws the cards of a message without its tool rows or prose", async () => {
    const message = {
      role: "assistant",
      timestamp: 1,
      content: [{ type: "text", text: "Here is the summary" }, uiCall({ action: "render", ui: PROGRAM })],
    } as unknown as Parameters<typeof MessageView>[0]["message"];
    const toolResults = new Map<string, ToolResultMessage>([
      ["call-1", { role: "toolResult", toolCallId: "call-1", content: [{ type: "text", text: "Accepted" }] }],
    ]);
    await act(async () => {
      root.render(
        createElement(I18nProvider, null, createElement(MessageView, { message, toolResults, cardsOnly: true })),
      );
    });
    await settle();

    expect(container.textContent).toContain("Deploy summary");
    expect(container.textContent).not.toContain("Visual reply");
    expect(container.textContent).not.toContain("Here is the summary");
  });
});

describe("the interface card", () => {
  it("holds a skeleton while a streaming program has nothing to draw yet", async () => {
    await mount(uiCall({ action: "render", ui: "" }), { isStreaming: true });

    expect(container.querySelector('[data-openui-card-state="skeleton"]')).not.toBeNull();
  });

  it("turns the streaming skeleton into the drawn card once the result lands", async () => {
    await mount(uiCall({ action: "render", ui: "" }), { isStreaming: true });
    expect(container.querySelector('[data-openui-card-state="skeleton"]')).not.toBeNull();

    await render(uiCall({ action: "render", ui: PROGRAM }), { settled: true });

    expect(container.textContent).toContain("Deploy summary");
    expect(container.querySelector('[data-openui-card-state="skeleton"]')).toBeNull();
    expect(container.querySelector("[data-openui-card]")).not.toBeNull();
  });

  it("replaces the skeleton with one line when a program cannot be drawn", async () => {
    await mount(uiCall({ action: "render", ui: "root = Nope([1])" }), { settled: true });

    expect(container.textContent).toContain("This card could not be displayed");
    expect(container.textContent).not.toContain("Unknown component");
    expect(container.querySelector('[data-openui-card-state="skeleton"]')).toBeNull();
  });

  it("still draws a card a past session made from a retired component", async () => {
    await mount(uiCall({ action: "render", ui: HISTORY_PROGRAM }), {
      settled: true,
      until: () => container.textContent.includes("Deploy to staging"),
    });

    expect(container.textContent).toContain("Deploy summary");
    expect(container.textContent).toContain("Deploy to staging");
  });

  it("keeps a streaming program on the skeleton instead of the failure line", async () => {
    await mount(uiCall({ action: "render", ui: "root = Nope([1])" }), { isStreaming: true });

    expect(container.querySelector('[data-openui-card-state="skeleton"]')).not.toBeNull();
    expect(container.textContent).not.toContain("This card could not be displayed");
  });

  it("stays inert where nothing can be filled", async () => {
    await mount(uiCall({ action: "render", ui: PROGRAM }), { settled: true });

    expect(container.querySelector("[data-openui-card]")?.hasAttribute("inert")).toBe(true);
  });

  it("fills the composer with the label of a button a past session drew", async () => {
    const { filled, reply } = recordingReply();
    await mount(uiCall({ action: "render", ui: HISTORY_PROGRAM }), { settled: true, reply });

    expect(container.querySelector("[data-openui-card]")?.hasAttribute("inert")).toBe(false);
    clickButton("Deploy to staging");

    expect(filled).toEqual(["[pi-work-ui reply]\nDeploy to staging"]);
  });

  it("fills every filled field with the label last", async () => {
    const { filled, reply } = recordingReply();
    await mount(uiCall({ action: "render", ui: FORM_PROGRAM }), { settled: true, reply });
    typeInto("destination", "Paris");
    clickButton("Book");

    expect(filled).toEqual(["[pi-work-ui reply]\ndestination: Paris\nBook"]);
  });
});

describe("the interface card source", () => {
  it("keeps the submitted program out of sight until asked for", async () => {
    await mount(uiCall({ action: "render", ui: PROGRAM }), { settled: true });

    expect(container.textContent).toContain("Deploy summary");
    expect(container.textContent).not.toContain("root = Stack");
    expect(sourceTrigger()).not.toBeNull();
  });

  it("shows the submitted program once the source entry is opened", async () => {
    await mount(uiCall({ action: "render", ui: PROGRAM }), { settled: true });
    const trigger = sourceTrigger();

    openSource();

    expect(trigger?.getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("root = Stack([summary])");

    openSource();

    expect(container.textContent).not.toContain("root = Stack");
  });
});
