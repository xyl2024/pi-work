// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesktopSessionSnapshot } from "@/lib/client/desktop-session-source";
import type { SessionSource } from "@/lib/shared/session-source";
import type { AgentMessage } from "@/lib/shared/types";
import { baseDesktopSnapshot, chatWindowElement, staticSessionSource } from "./support/chat-window-fixture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const PAIRS = 40;
const SCROLL_TO_CALLS: ScrollToOptions[] = [];

beforeEach(() => {
  SCROLL_TO_CALLS.length = 0;
  window.localStorage.clear();
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollTo = function (this: Element, options?: ScrollToOptions | number) {
    if (typeof options === "object" && options !== null) SCROLL_TO_CALLS.push(options);
  } as typeof Element.prototype.scrollTo;
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal(
    "fetch",
    async () => new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeLongSession() {
  const messages: AgentMessage[] = [];
  const entryIds: string[] = [];
  const entryTimestamps: number[] = [];
  for (let i = 0; i < PAIRS; i++) {
    messages.push({ role: "user", content: `question ${i}`, timestamp: 1_000 + i * 2 } as AgentMessage);
    entryIds.push(`entry-${i * 2}`);
    entryTimestamps.push(1_000 + i * 2);
    messages.push({
      role: "assistant",
      content: [{ type: "text", text: `answer ${i}` }],
      model: "m",
      provider: "p",
      timestamp: 1_001 + i * 2,
    } as unknown as AgentMessage);
    entryIds.push(`entry-${i * 2 + 1}`);
    entryTimestamps.push(1_001 + i * 2);
  }
  return { messages, entryIds, entryTimestamps };
}

function makeSource(snapshot: DesktopSessionSnapshot): SessionSource {
  return staticSessionSource(snapshot);
}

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

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mount(source: SessionSource) {
  await act(async () => {
    root.render(chatWindowElement(source));
  });
  await flush();
}

function tickIds(): string[] {
  return [...container.querySelectorAll<HTMLElement>("[data-minimap-item-id]")].map(
    (element) => element.dataset.minimapItemId ?? "",
  );
}

const FULL_TICK_IDS = Array.from({ length: PAIRS }, (_, index) => `entry-${index * 2}`);

describe("UserMessageMinimap in a long session", () => {
  it("keeps ticks for every user message even when earlier ones are outside the rendered window", async () => {
    const session = makeLongSession();
    await mount(makeSource(baseDesktopSnapshot({ sessionId: "s1", ...session })));

    expect(tickIds()).toEqual(FULL_TICK_IDS);
    expect(container.querySelector('[data-entry-id="entry-0"]')).toBeNull();
  });

  it("expands the window before scrolling and highlighting when clicking a tick outside it", async () => {
    const session = makeLongSession();
    await mount(makeSource(baseDesktopSnapshot({ sessionId: "s1", ...session })));
    const tick = container.querySelector<HTMLElement>('[data-minimap-item-id="entry-0"]');
    if (!tick) throw new Error("missing earliest tick");

    await act(async () => {
      tick.click();
    });
    await flush();

    expect(container.querySelector('[data-entry-id="entry-0"]')).not.toBeNull();
    expect(container.querySelector('[data-entry-id="entry-0"] .search-flash')).not.toBeNull();
    expect(SCROLL_TO_CALLS.some((options) => options.behavior === "smooth")).toBe(true);
    expect(tickIds()).toEqual(FULL_TICK_IDS);
  });

  it("keeps the full tick list in order after scrolling expands an earlier window", async () => {
    const session = makeLongSession();
    await mount(makeSource(baseDesktopSnapshot({ sessionId: "s1", ...session })));
    const transcript = container.querySelector<HTMLElement>(".chat-transcript");
    if (!transcript) throw new Error("missing transcript");

    await act(async () => {
      transcript.dispatchEvent(new Event("scroll"));
    });
    await flush();

    expect(container.querySelector('[data-entry-id="entry-0"]')).not.toBeNull();
    expect(tickIds()).toEqual(FULL_TICK_IDS);
  });
});
