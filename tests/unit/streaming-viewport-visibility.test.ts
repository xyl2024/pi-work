// @vitest-environment jsdom
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStreamingViewportHeight } from "@/components/chat/chat-window/hooks/useStreamingViewportHeight";
import {
  STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX,
  STREAMING_VIEWPORT_FALLBACK_HEIGHT_PX,
  streamingViewportFloor,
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
      [...this.targets].map((target) => ({ target }) as ResizeObserverEntry),
      this as unknown as ResizeObserver,
    );
  }
}

const TRANSCRIPT_PADDING_BOTTOM = 80;
const VIEWPORT_MARGIN_BOTTOM = 16;
const USER_MESSAGE_GAP = 16;

const layout = {
  visible: true,
  transcriptClientHeight: 700,
  transcriptScrollTop: 0,
  historyHeight: 0,
  userMessageHeight: 112,
  viewportContentHeight: 40,
  panelBelowViewport: 0,
  windowHeight: 1080,
};

let transcript: HTMLDivElement;
let userMessage: HTMLDivElement;
let viewport: HTMLDivElement;
let panel: HTMLDivElement;
let container: HTMLDivElement;
let root: Root | undefined;
let maxHeight = 0;
let didUserMessageGrow: () => boolean = () => false;
let active = true;

function defineMetric(element: HTMLElement, name: string, read: () => number) {
  Object.defineProperty(element, name, { configurable: true, get: read });
}

function viewportTop(): number {
  return layout.historyHeight + layout.userMessageHeight + USER_MESSAGE_GAP;
}

function buildLayout() {
  transcript = document.createElement("div");
  transcript.style.paddingBottom = `${TRANSCRIPT_PADDING_BOTTOM}px`;
  defineMetric(transcript, "clientHeight", () => (layout.visible ? layout.transcriptClientHeight : 0));

  userMessage = document.createElement("div");
  userMessage.getBoundingClientRect = () => ({ top: layout.historyHeight - layout.transcriptScrollTop }) as DOMRect;

  viewport = document.createElement("div");
  viewport.setAttribute("data-streaming-message-viewport", "");
  viewport.style.marginBottom = `${VIEWPORT_MARGIN_BOTTOM}px`;
  viewport.getBoundingClientRect = () => ({ top: viewportTop() - layout.transcriptScrollTop }) as DOMRect;
  defineMetric(viewport, "offsetHeight", () => (layout.visible ? layout.viewportContentHeight : 0));

  panel = document.createElement("div");
  panel.getBoundingClientRect = () => ({ height: layout.panelBelowViewport }) as DOMRect;

  transcript.append(userMessage, viewport, panel);
  document.body.append(transcript);
}

function Harness() {
  const { maxHeight: measured, didUserMessageGrow: grown } = useStreamingViewportHeight({
    active,
    transcriptRef: { current: transcript },
    userMessageRef: { current: userMessage },
  });
  useLayoutEffect(() => {
    maxHeight = measured;
    didUserMessageGrow = grown;
  }, [measured, grown]);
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

async function mount(nextActive: boolean) {
  active = nextActive;
  await act(async () => root?.render(createElement(Harness)));
  await flush();
}

function roomKeepingUserMessageVisible(): number {
  return (
    layout.transcriptClientHeight -
    layout.userMessageHeight -
    USER_MESSAGE_GAP -
    TRANSCRIPT_PADDING_BOTTOM -
    VIEWPORT_MARGIN_BOTTOM
  );
}

beforeEach(async () => {
  ControllableResizeObserver.instances = [];
  vi.stubGlobal("ResizeObserver", ControllableResizeObserver);
  Object.defineProperty(window, "innerHeight", { configurable: true, get: () => layout.windowHeight });
  layout.visible = true;
  layout.transcriptClientHeight = 700;
  layout.transcriptScrollTop = 0;
  layout.historyHeight = 0;
  layout.userMessageHeight = 112;
  layout.viewportContentHeight = 40;
  layout.panelBelowViewport = 0;
  layout.windowHeight = 1080;
  maxHeight = 0;
  buildLayout();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await mount(true);
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  container.remove();
  transcript.remove();
  vi.unstubAllGlobals();
});

describe("streaming viewport height from the room around it", () => {
  it("keeps the last user message fully visible above the viewport", () => {
    expect(maxHeight).toBe(roomKeepingUserMessageVisible());
    expect(
      maxHeight + layout.userMessageHeight + USER_MESSAGE_GAP + TRANSCRIPT_PADDING_BOTTOM + VIEWPORT_MARGIN_BOTTOM,
    ).toBeLessThanOrEqual(layout.transcriptClientHeight);
  });

  it("does not count history above the user message, because scrolling takes it away", async () => {
    layout.historyHeight = 2400;
    layout.transcriptScrollTop = 2400;
    await emitResize();
    expect(maxHeight).toBe(roomKeepingUserMessageVisible());
  });

  it("follows a user message that grows or shrinks", async () => {
    layout.userMessageHeight = 240;
    await emitResize();
    expect(maxHeight).toBe(roomKeepingUserMessageVisible());
  });

  it("leaves room for whatever renders below the viewport", async () => {
    layout.panelBelowViewport = 120;
    await emitResize();
    expect(maxHeight).toBe(roomKeepingUserMessageVisible() - 120);
  });

  it("follows the transcript when the window resizes", async () => {
    layout.transcriptClientHeight = 620;
    await emitResize();
    expect(maxHeight).toBe(roomKeepingUserMessageVisible());
  });

  it("stops at the absolute ceiling instead of tracking a tall window", async () => {
    layout.transcriptClientHeight = 1600;
    layout.windowHeight = 2160;
    await emitResize();
    expect(maxHeight).toBe(STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX);
  });

  it("keeps its height while a session tab is hidden", async () => {
    const settled = maxHeight;
    layout.visible = false;
    await emitResize();
    expect(maxHeight).toBe(settled);

    layout.visible = true;
    await emitResize();
    expect(maxHeight).toBe(roomKeepingUserMessageVisible());
  });

  it("replaces the fallback height with the measured room once the turn starts", async () => {
    await mount(false);
    expect(maxHeight).toBe(STREAMING_VIEWPORT_FALLBACK_HEIGHT_PX);

    await mount(true);
    await emitResize();
    expect(maxHeight).toBe(roomKeepingUserMessageVisible());
  });

  it("does not chase the streaming content, so a growing answer cannot make it flip-flop", async () => {
    const settled: number[] = [];
    for (const contentHeight of [40, 300, 476, 477, 560, 720, 1400, 477, 476]) {
      layout.viewportContentHeight = contentHeight;
      await emitResize();
      settled.push(maxHeight);
    }
    expect(new Set(settled)).toEqual(new Set([roomKeepingUserMessageVisible()]));
  });

  it("keeps a readable viewport when an expanded user message eats the whole transcript", async () => {
    layout.userMessageHeight = 2400;
    await emitResize();
    expect(maxHeight).toBe(streamingViewportFloor(layout.windowHeight));
  });

  it("keeps a readable viewport when the tail pushes the room under the floor", async () => {
    layout.panelBelowViewport = 700;
    await emitResize();
    expect(maxHeight).toBe(streamingViewportFloor(layout.windowHeight));
  });

  it("reports a user message that grew since the last measurement", async () => {
    expect(didUserMessageGrow()).toBe(false);
    layout.userMessageHeight = 480;
    expect(didUserMessageGrow()).toBe(true);
    await emitResize();
    expect(didUserMessageGrow()).toBe(false);
  });
});
