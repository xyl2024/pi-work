// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUserMessageMinimapActiveItem } from "@/components/chat/chat-window/hooks/useUserMessageMinimapActiveItem";
import type { UserMessageMinimapItem } from "@/lib/shared/user-message-minimap";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface FakeRow {
  top: number;
  height: number;
  reads: number;
}

const CONTAINER_RECT_TOP = 40;
const CLIENT_HEIGHT = 800;
const SCROLL_HEIGHT = 10000;

let scrollTop = 0;
let following = false;
let items: UserMessageMinimapItem[] = [];
let active: number | null = null;
let frames: Array<{ id: number; callback: FrameRequestCallback }> = [];
let nextFrameId = 1;
let container: HTMLDivElement;
let rail: HTMLDivElement;
let host: HTMLDivElement;
let root: Root;
let rows = new Map<string, FakeRow>();

const scrollContainerRef = { current: null as HTMLDivElement | null };

function item(id: string, visibleIndex: number): UserMessageMinimapItem {
  return { id, visibleIndex, preview: { kind: "text", text: id } };
}

function addRow(id: string, top: number, height = 120): void {
  const row: FakeRow = { top, height, reads: 0 };
  rows.set(id, row);
  const el = document.createElement("div");
  el.dataset.entryId = id;
  el.getBoundingClientRect = () => {
    row.reads += 1;
    const top = CONTAINER_RECT_TOP + row.top - scrollTop;
    return { top, bottom: top + row.height } as DOMRect;
  };
  container.append(el);
}

function rectReads(): number {
  return [...rows.values()].reduce((total, row) => total + row.reads, 0);
}

function resetRectReads(): void {
  for (const row of rows.values()) row.reads = 0;
}

function Harness() {
  const value = useUserMessageMinimapActiveItem({ scrollContainerRef, items, following });
  useEffect(() => {
    active = value;
  });
  return null;
}

async function render(): Promise<void> {
  await act(async () => root.render(createElement(Harness)));
}

async function flushFrames(): Promise<void> {
  const pending = frames;
  frames = [];
  await act(async () => {
    for (const frame of pending) frame.callback(16);
  });
}

async function scrollTo(top: number): Promise<void> {
  scrollTop = top;
  await act(async () => {
    container.dispatchEvent(new Event("scroll"));
  });
}

beforeEach(async () => {
  scrollTop = 0;
  following = false;
  active = null;
  frames = [];
  nextFrameId = 1;
  rows = new Map();
  items = [item("entry-a", 0), item("entry-b", 2), item("entry-c", 4)];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const id = nextFrameId++;
    frames.push({ id, callback });
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames = frames.filter((frame) => frame.id !== id);
  });
  container = document.createElement("div");
  Object.defineProperty(container, "clientHeight", { configurable: true, get: () => CLIENT_HEIGHT });
  Object.defineProperty(container, "scrollHeight", { configurable: true, get: () => SCROLL_HEIGHT });
  Object.defineProperty(container, "scrollTop", {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrollTop = value;
    },
  });
  container.getBoundingClientRect = () =>
    ({ top: CONTAINER_RECT_TOP, bottom: CONTAINER_RECT_TOP + CLIENT_HEIGHT }) as DOMRect;
  addRow("entry-a", 200);
  addRow("entry-b", 900);
  addRow("entry-c", 1800);
  rail = document.createElement("div");
  document.body.append(rail);
  scrollContainerRef.current = container;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await render();
  await flushFrames();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  rail.remove();
  scrollContainerRef.current = null;
  vi.unstubAllGlobals();
});

describe("useUserMessageMinimapActiveItem", () => {
  it("selects the item the reading line has reached once frames flush", async () => {
    expect(active).toBe(0);

    await scrollTo(900);
    await flushFrames();

    expect(active).toBe(2);
  });

  it("starts listening to scrolls once the container is attached after the first render", async () => {
    scrollContainerRef.current = null;
    await render();
    await flushFrames();

    scrollTop = 900;
    container.dispatchEvent(new Event("scroll"));
    await flushFrames();
    expect(active).toBe(0);

    scrollContainerRef.current = container;
    await render();
    await flushFrames();
    expect(active).toBe(2);

    await scrollTo(0);
    await flushFrames();
    expect(active).toBe(0);
  });

  it("coalesces multiple scroll events into one animation frame", async () => {
    await scrollTo(300);
    await scrollTo(900);

    expect(frames).toHaveLength(1);
    await flushFrames();
    expect(active).toBe(2);
  });

  it("keeps the previous item until the reading line reaches the following row top", async () => {
    await scrollTo(700);
    await flushFrames();
    expect(active).toBe(0);

    await scrollTo(803);
    await flushFrames();
    expect(active).toBe(0);

    await scrollTo(804);
    await flushFrames();
    expect(active).toBe(2);

    await scrollTo(1703);
    await flushFrames();
    expect(active).toBe(2);

    await scrollTo(1704);
    await flushFrames();
    expect(active).toBe(4);
  });

  it("points at the last item while following the bottom without reading row geometry", async () => {
    resetRectReads();
    following = true;
    await render();
    await flushFrames();
    expect(active).toBe(4);
    expect(rectReads()).toBe(0);

    await scrollTo(900);
    await flushFrames();
    expect(active).toBe(4);
    expect(rectReads()).toBe(0);
  });

  it("measures rows again once following stops", async () => {
    resetRectReads();
    following = true;
    await render();
    await flushFrames();
    expect(active).toBe(4);

    following = false;
    scrollTop = 0;
    await render();
    await flushFrames();

    expect(active).toBe(0);
    expect(rectReads()).toBeGreaterThan(0);
  });

  it("ignores scrolling inside the rail itself", async () => {
    await flushFrames();
    const readsBefore = rectReads();

    await act(async () => {
      rail.dispatchEvent(new Event("scroll"));
    });

    expect(frames).toHaveLength(0);
    expect(rectReads()).toBe(readsBefore);
    expect(active).toBe(0);
  });

  it("leaves no active item when no user row is rendered", async () => {
    container.replaceChildren();
    rows = new Map();

    await scrollTo(900);
    await flushFrames();

    expect(active).toBeNull();
  });

  it("ignores rows whose entry is not a minimap item", async () => {
    addRow("entry-assistant", 0);

    await scrollTo(900);
    await flushFrames();

    expect(active).toBe(2);
  });
});
