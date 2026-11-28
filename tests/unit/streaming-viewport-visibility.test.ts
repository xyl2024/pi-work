// @vitest-environment jsdom
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStreamingViewportHeight } from "@/components/chat/chat-window/hooks/useStreamingViewportHeight";
import {
  STREAMING_STATUS_ROW_HEIGHT_PX,
  STREAMING_TRANSCRIPT_PADDING_BOTTOM_PX,
  STREAMING_TRANSCRIPT_PADDING_TOP_PX,
  STREAMING_VIEWPORT_FALLBACK_HEIGHT_PX,
  STREAMING_VIEWPORT_MARGIN_BOTTOM_PX,
  resolveStreamingViewportHeight,
} from "@/lib/shared/streamingViewportHeight";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ControllableResizeObserver {
  static instances: ControllableResizeObserver[] = [];
  readonly targets = new Set<Element>();
  constructor(readonly callback: ResizeObserverCallback) {
    ControllableResizeObserver.instances.push(this);
  }
  observe(target: Element) {
    this.targets.add(target);
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    this.targets.clear();
  }
  emit() {
    this.callback(
      [...this.targets].map((target) => ({ target } as ResizeObserverEntry)),
      this as unknown as ResizeObserver,
    );
  }
}

const USER_MESSAGE_HEIGHT = 112;

const layout = {
  visible: true,
  transcriptClientHeight: 800,
  viewportContentHeight: 40,
  windowHeight: 1080,
};

let transcript: HTMLDivElement;
let viewport: HTMLDivElement;
let userMessage: HTMLDivElement;
let container: HTMLDivElement;
let root: Root | undefined;
let maxHeight = 0;
let active = true;

function defineMetric(element: HTMLElement, name: string, read: () => number) {
  Object.defineProperty(element, name, { configurable: true, get: read });
}

function viewportOffsetHeight(): number {
  if (!layout.visible) return 0;
  return Math.min(maxHeight, layout.viewportContentHeight);
}

function transcriptContentHeight(): number {
  return (
    STREAMING_TRANSCRIPT_PADDING_TOP_PX +
    USER_MESSAGE_HEIGHT +
    viewportOffsetHeight() +
    STREAMING_VIEWPORT_MARGIN_BOTTOM_PX +
    STREAMING_STATUS_ROW_HEIGHT_PX +
    STREAMING_TRANSCRIPT_PADDING_BOTTOM_PX
  );
}

function buildLayout() {
  transcript = document.createElement("div");
  transcript.style.paddingTop = `${STREAMING_TRANSCRIPT_PADDING_TOP_PX}px`;
  transcript.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  defineMetric(transcript, "clientHeight", () => (layout.visible ? layout.transcriptClientHeight : 0));
  defineMetric(transcript, "scrollHeight", () =>
    layout.visible ? Math.max(transcriptContentHeight(), layout.transcriptClientHeight) : 0,
  );
  defineMetric(transcript, "scrollTop", () => 0);

  userMessage = document.createElement("div");
  userMessage.getBoundingClientRect = () => ({ top: STREAMING_TRANSCRIPT_PADDING_TOP_PX }) as DOMRect;
  defineMetric(userMessage, "offsetHeight", () => (layout.visible ? USER_MESSAGE_HEIGHT : 0));

  viewport = document.createElement("div");
  viewport.setAttribute("data-streaming-message-viewport", "");
  defineMetric(viewport, "offsetHeight", viewportOffsetHeight);
  defineMetric(viewport, "clientHeight", viewportOffsetHeight);
  defineMetric(viewport, "scrollHeight", () => (layout.visible ? layout.viewportContentHeight : 0));

  transcript.append(userMessage, viewport);
  document.body.append(transcript);
}

function Harness() {
  const { maxHeight: measured } = useStreamingViewportHeight({
    active,
    transcriptRef: { current: transcript },
    userMessageRef: { current: userMessage },
    userScrollingUpRef: { current: false },
  });
  useLayoutEffect(() => {
    maxHeight = measured;
  }, [measured]);
  return null;
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function emitResize() {
  await act(async () => {
    for (const observer of ControllableResizeObserver.instances) observer.emit();
  });
  await flush();
}

function budget(): number {
  return resolveStreamingViewportHeight({
    transcriptClientHeight: layout.transcriptClientHeight,
    userMessageBlockHeight: USER_MESSAGE_HEIGHT,
    windowHeight: layout.windowHeight,
  });
}

async function mount(nextActive: boolean) {
  active = nextActive;
  await act(async () => root?.render(createElement(Harness)));
  await flush();
}

beforeEach(async () => {
  ControllableResizeObserver.instances = [];
  vi.stubGlobal("ResizeObserver", ControllableResizeObserver);
  Object.defineProperty(window, "innerHeight", { configurable: true, get: () => layout.windowHeight });
  layout.visible = true;
  layout.transcriptClientHeight = 800;
  layout.viewportContentHeight = 40;
  layout.windowHeight = 1080;
  maxHeight = 0;
  buildLayout();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await mount(true);
});

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = undefined;
  container.remove();
  transcript.remove();
  vi.unstubAllGlobals();
});

describe("streaming viewport height while a session tab is hidden", () => {
  it("keeps the budget it had instead of collapsing to the floor", async () => {
    expect(maxHeight).toBe(budget());

    layout.visible = false;
    await emitResize();
    expect(maxHeight).toBe(budget());

    layout.viewportContentHeight = 700;
    await emitResize();
    expect(maxHeight).toBe(budget());

    layout.visible = true;
    await emitResize();
    expect(maxHeight).toBe(budget());
  });

  it("replaces the fallback height with the budget once the turn starts", async () => {
    layout.transcriptClientHeight = 1000;
    layout.windowHeight = 2160;
    layout.viewportContentHeight = 700;

    await mount(false);
    expect(maxHeight).toBe(STREAMING_VIEWPORT_FALLBACK_HEIGHT_PX);
    expect(budget()).toBeGreaterThan(STREAMING_VIEWPORT_FALLBACK_HEIGHT_PX);

    await mount(true);
    await emitResize();
    expect(maxHeight).toBe(budget());
  });
});
