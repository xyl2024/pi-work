// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TRANSCRIPT_GROWTH_SETTLE_GRACE_MS,
  useTranscriptGrowthFollow,
} from "@/components/chat/chat-window/hooks/useTranscriptGrowthFollow";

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
    this.callback([], this as unknown as ResizeObserver);
  }
}

const layout = { active: true, visible: true, contentHeight: 300, userMessageHeight: 112 };

let transcript: HTMLDivElement;
let content: HTMLDivElement;
let userMessage: HTMLDivElement;
let container: HTMLDivElement;
let root: Root | undefined;
let increases: number[] = [];
let userMessageGrowths = 0;

const transcriptRef = { current: null as HTMLDivElement | null };
const contentRef = { current: null as HTMLDivElement | null };
const userMessageRef = { current: null as HTMLDivElement | null };

function defineMetric(element: HTMLElement, name: string, read: () => number) {
  Object.defineProperty(element, name, { configurable: true, get: read });
}

function Harness() {
  useTranscriptGrowthFollow({
    active: layout.active,
    transcriptRef,
    contentRef,
    userMessageRef,
    onHeightIncrease: (heightDelta) => increases.push(heightDelta),
    onUserMessageGrowth: () => {
      userMessageGrowths += 1;
    },
  });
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

async function render() {
  await act(async () => root?.render(createElement(Harness)));
  await flush();
}

beforeEach(async () => {
  ControllableResizeObserver.instances = [];
  vi.stubGlobal("ResizeObserver", ControllableResizeObserver);
  layout.active = true;
  layout.visible = true;
  layout.contentHeight = 300;
  layout.userMessageHeight = 112;
  increases = [];
  userMessageGrowths = 0;

  transcript = document.createElement("div");
  defineMetric(transcript, "clientHeight", () => (layout.visible ? 700 : 0));
  content = document.createElement("div");
  defineMetric(content, "offsetHeight", () => layout.contentHeight);
  userMessage = document.createElement("div");
  defineMetric(userMessage, "offsetHeight", () => layout.userMessageHeight);
  transcript.append(userMessage, content);
  document.body.append(transcript);

  transcriptRef.current = transcript;
  contentRef.current = content;
  userMessageRef.current = userMessage;

  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await render();
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  container.remove();
  transcript.remove();
  transcriptRef.current = null;
  contentRef.current = null;
  userMessageRef.current = null;
  vi.unstubAllGlobals();
});

describe("transcript growth follow", () => {
  it("reports the growth of the transcript content", async () => {
    layout.contentHeight = 420;
    await emitResize();
    expect(increases).toEqual([120]);
  });

  it("ignores content that shrinks", async () => {
    layout.contentHeight = 180;
    await emitResize();
    expect(increases).toEqual([]);
  });

  it("treats a user message that grew as the user's own doing instead of growth to follow", async () => {
    layout.userMessageHeight = 480;
    layout.contentHeight = 668;
    await emitResize();
    expect(userMessageGrowths).toBe(1);
    expect(increases).toEqual([]);
  });

  it("follows the content again after the user message stopped growing", async () => {
    layout.userMessageHeight = 480;
    layout.contentHeight = 668;
    await emitResize();
    layout.contentHeight = 700;
    await emitResize();
    expect(increases).toEqual([32]);
  });

  it("measures nothing while the session tab is hidden", async () => {
    layout.visible = false;
    layout.contentHeight = 500;
    await emitResize();
    expect(increases).toEqual([]);

    layout.visible = true;
    await emitResize();
    expect(increases).toEqual([200]);
  });

  it("rebinds without reporting a jump when the content element is replaced", async () => {
    const replacement = document.createElement("div");
    defineMetric(replacement, "offsetHeight", () => layout.contentHeight);
    transcript.append(replacement);
    contentRef.current = replacement;
    await render();
    expect(increases).toEqual([]);

    layout.contentHeight = 360;
    await emitResize();
    expect(increases).toEqual([60]);
  });

  it("keeps following the growth that lands as the turn settles", async () => {
    layout.active = false;
    await render();
    layout.contentHeight = 365;
    await emitResize();
    expect(increases).toEqual([65]);
  });

  it("extends the settle window whenever the content keeps growing", async () => {
    layout.active = false;
    await render();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, TRANSCRIPT_GROWTH_SETTLE_GRACE_MS - 200));
    });
    layout.contentHeight = 360;
    await emitResize();
    expect(increases).toEqual([60]);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, TRANSCRIPT_GROWTH_SETTLE_GRACE_MS - 200));
    });
    layout.contentHeight = 420;
    await emitResize();
    expect(increases).toEqual([60, 60]);
  });

  it("stops observing once the settle growth had time to land", async () => {
    layout.active = false;
    await render();
    expect(ControllableResizeObserver.instances.some((observer) => observer.targets.size > 0)).toBe(true);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, TRANSCRIPT_GROWTH_SETTLE_GRACE_MS + 80));
    });
    expect(ControllableResizeObserver.instances.every((observer) => observer.targets.size === 0)).toBe(true);
  });
});
