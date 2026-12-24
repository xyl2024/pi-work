// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deriveDesktopSessionSourceState, type DesktopSessionSnapshot } from "@/lib/client/desktop-session-source";
import type { SessionSource, SessionSourceState } from "@/lib/shared/session-source";
import type { AgentMessage } from "@/lib/shared/types";
import { EMPTY_SESSION_STREAM, baseDesktopSnapshot, chatWindowElement } from "./support/chat-window-fixture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const messages: AgentMessage[] = [
  { role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 } as unknown as AgentMessage,
  {
    role: "assistant",
    content: [{ type: "text", text: "hello" }],
    model: "m",
    provider: "p",
    timestamp: 2,
  } as unknown as AgentMessage,
];

let scrollCalls: ScrollToOptions[] = [];
let container: HTMLDivElement;
let root: Root;

function makeSource(initial: Partial<DesktopSessionSnapshot>) {
  let snapshot: DesktopSessionSnapshot = baseDesktopSnapshot(initial);
  const listeners = new Set<() => void>();
  let cached: SessionSourceState | null = null;
  const source: SessionSource = {
    handles: {
      scrollContainer: { current: null },
      messagesEnd: { current: null },
      lastUserMessage: { current: null },
      pendingScrollToBottom: { current: false },
    },
    streaming: { subscribe: () => () => {}, getSnapshot: () => EMPTY_SESSION_STREAM },
    getState: () => {
      if (!cached) cached = deriveDesktopSessionSourceState(snapshot);
      return cached;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send: async () => true,
    sendQueued: async () => {},
    abort: async () => {},
    selectModel: async () => {},
    switchSession: async () => {},
    createSession: async () => {},
  };
  return {
    source,
    set(next: Partial<DesktopSessionSnapshot>) {
      snapshot = { ...snapshot, ...next };
      cached = null;
      for (const listener of listeners) listener();
    },
  };
}

beforeEach(() => {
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
  Object.defineProperty(Element.prototype, "scrollHeight", { configurable: true, get: () => 5000 });
  Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => 600 });
  Object.defineProperty(Element.prototype, "scrollTop", { configurable: true, writable: true, value: 0 });
  Element.prototype.scrollTo = ((options?: ScrollToOptions | number, y?: number) => {
    const settings = typeof options === "number" ? { top: y ?? 0 } : (options ?? {});
    scrollCalls.push(settings);
  }) as typeof Element.prototype.scrollTo;
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal(
    "fetch",
    async () => new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } }),
  );
  scrollCalls = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("chat initial scroll", () => {
  it("lands at the bottom when the loading session delivers its transcript", async () => {
    const session = makeSource({ loading: true, messages: [] });
    await act(async () => root.render(chatWindowElement(session.source)));
    await flush();
    expect(scrollCalls).toEqual([]);

    await act(async () => session.set({ loading: false, messages }));
    await flush();

    expect(scrollCalls).toEqual([{ top: 5000, behavior: "instant" }]);
  });

  it("lands at the bottom when the same window switches to another session", async () => {
    const session = makeSource({ loading: false, sessionId: "a", messages });
    await act(async () => root.render(chatWindowElement(session.source)));
    await flush();
    scrollCalls = [];

    await act(async () => session.set({ sessionId: "b", messages: [] }));
    await act(async () => session.set({ sessionId: "b", messages }));
    await flush();

    expect(scrollCalls).toEqual([{ top: 5000, behavior: "instant" }]);
  });
});
