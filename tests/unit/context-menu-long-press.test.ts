// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ContextMenuProvider, useContextMenu } from "@/components/ui/ContextMenu";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";
import { SessionItem } from "@/components/sessions/SessionItem";
import type { SessionInfo } from "@/lib/shared/types";
import { LONG_PRESS_DURATION_MS } from "@/lib/client/long-press";

function MenuTarget() {
  const cm = useContextMenu();
  return createElement("div", {
    "data-testid": "target",
    onContextMenu: (event: React.MouseEvent) => {
      event.preventDefault();
      cm.open({
        x: event.clientX,
        y: event.clientY,
        items: [{ key: "rename", label: "Rename", onSelect: () => {} }],
      });
    },
  });
}

function NativeTarget() {
  return createElement("div", { "data-testid": "native", "data-long-press-native": "" });
}

function InputTarget() {
  return createElement("input", { "data-testid": "input" });
}

function PlainTarget() {
  return createElement("div", { "data-testid": "plain" });
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function mount(): void {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const tree: ReactNode = createElement(ContextMenuProvider, null, [
    createElement(MenuTarget, { key: "menu" }),
    createElement(NativeTarget, { key: "native" }),
    createElement(InputTarget, { key: "input" }),
    createElement(PlainTarget, { key: "plain" }),
  ]);
  act(() => root?.render(tree));
}

function touchEvent(type: string, points: Array<{ clientX: number; clientY: number }>): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", { value: points });
  return event;
}

function touch(target: Element, type: string, points: Array<{ clientX: number; clientY: number }>): void {
  act(() => {
    target.dispatchEvent(touchEvent(type, points));
  });
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function menu(): Element | null {
  return document.querySelector("[role='menu']");
}

function target(testId: string): Element {
  const element = document.querySelector(`[data-testid='${testId}']`);
  if (!element) throw new Error(`missing ${testId}`);
  return element;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  vi.useRealTimers();
});

describe("long press opens the context menu", () => {
  it("opens the menu after holding a finger still for the threshold", () => {
    vi.useFakeTimers();
    mount();
    expect(menu()).toBeNull();

    touch(target("target"), "touchstart", [{ clientX: 20, clientY: 30 }]);
    advance(LONG_PRESS_DURATION_MS - 1);
    expect(menu()).toBeNull();

    advance(1);
    expect(menu()).not.toBeNull();
  });

  it("stays closed when the finger moves beyond the tolerance", () => {
    vi.useFakeTimers();
    mount();

    touch(target("target"), "touchstart", [{ clientX: 20, clientY: 30 }]);
    touch(target("target"), "touchmove", [{ clientX: 20, clientY: 120 }]);
    advance(LONG_PRESS_DURATION_MS * 3);

    expect(menu()).toBeNull();
  });

  it("stays closed when the gesture is cancelled", () => {
    vi.useFakeTimers();
    mount();

    touch(target("target"), "touchstart", [{ clientX: 20, clientY: 30 }]);
    touch(target("target"), "touchcancel", []);
    advance(LONG_PRESS_DURATION_MS * 3);

    expect(menu()).toBeNull();
  });

  it("ignores targets that keep their native long press", () => {
    vi.useFakeTimers();
    mount();

    touch(target("native"), "touchstart", [{ clientX: 20, clientY: 30 }]);
    advance(LONG_PRESS_DURATION_MS * 3);
    touch(target("input"), "touchstart", [{ clientX: 20, clientY: 30 }]);
    advance(LONG_PRESS_DURATION_MS * 3);

    expect(menu()).toBeNull();
  });

  it("leaves the gesture alone when no menu handler takes the long press", () => {
    vi.useFakeTimers();
    mount();

    touch(target("plain"), "touchstart", [{ clientX: 20, clientY: 30 }]);
    advance(LONG_PRESS_DURATION_MS);
    const end = touchEvent("touchend", []);
    act(() => {
      target("plain").dispatchEvent(end);
    });

    expect(menu()).toBeNull();
    expect(end.defaultPrevented).toBe(false);
  });
});

describe("the compat mouse events that follow a long press", () => {
  it("do not close the menu that the long press just opened", () => {
    vi.useFakeTimers();
    mount();

    touch(target("target"), "touchstart", [{ clientX: 20, clientY: 30 }]);
    advance(LONG_PRESS_DURATION_MS);
    expect(menu()).not.toBeNull();

    act(() => {
      target("target").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    expect(menu()).not.toBeNull();
  });

  it("still close the menu on a later click outside", () => {
    vi.useFakeTimers();
    mount();

    touch(target("target"), "touchstart", [{ clientX: 20, clientY: 30 }]);
    advance(LONG_PRESS_DURATION_MS);
    expect(menu()).not.toBeNull();

    advance(LONG_PRESS_DURATION_MS * 4);
    act(() => {
      target("target").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    expect(menu()).toBeNull();
  });

  it("close the menu when the next touch lands outside it", () => {
    vi.useFakeTimers();
    mount();

    touch(target("target"), "touchstart", [{ clientX: 20, clientY: 30 }]);
    advance(LONG_PRESS_DURATION_MS);
    expect(menu()).not.toBeNull();

    touch(target("native"), "touchstart", [{ clientX: 40, clientY: 60 }]);
    expect(menu()).toBeNull();
  });
});

describe("session row menus", () => {
  let rowRoot: Root | null = null;
  let rowContainer: HTMLDivElement | null = null;

  const session: SessionInfo = {
    id: "s1",
    name: "Refactor the parser",
    cwd: "/home/me/pi-work",
    path: "/home/me/.pi/sessions/s1.jsonl",
    modified: new Date().toISOString(),
    created: new Date().toISOString(),
    messageCount: 3,
    firstMessage: "Refactor the parser",
    running: false,
  };

  afterEach(() => {
    act(() => rowRoot?.unmount());
    rowRoot = null;
    rowContainer?.remove();
    rowContainer = null;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 768 });
  });

  function stubViewport(width: number): void {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    window.matchMedia = ((query: string) => ({
      matches: width < 768 && query.includes("max-width: 767px"),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
  }

  function mountRow(openInTab: boolean, width: number): HTMLDivElement {
    stubViewport(width);
    rowContainer = document.createElement("div");
    document.body.append(rowContainer);
    rowRoot = createRoot(rowContainer);
    act(() =>
      rowRoot?.render(
        createElement(
          I18nProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(SessionItem, {
              session,
              isSelected: false,
              openInTab,
              onClick: () => {},
            }),
          ),
        ),
      ),
    );
    return rowContainer;
  }

  function rightClick(element: Element): void {
    act(() => {
      element.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 40 }),
      );
    });
  }

  it("leaves the desktop right click without a row menu", () => {
    const mounted = mountRow(false, 1400);

    const row = mounted.querySelector<HTMLElement>("[data-hit-surface]");
    if (!row) throw new Error("missing session row");
    rightClick(row);

    expect(document.querySelector("[role='menu']")).toBeNull();
  });

  it("opens the row menu from a long press on a narrow screen", () => {
    vi.useFakeTimers();
    const mounted = mountRow(false, 360);

    const row = mounted.querySelector<HTMLElement>("[data-hit-surface]");
    if (!row) throw new Error("missing session row");
    rightClick(row);

    expect(document.querySelector("[role='menu']")).not.toBeNull();
    expect(document.body.textContent).toContain("Rename");
  });

  it("marks a session that already has a tab, in the drawer only", () => {
    const narrowMount = mountRow(true, 360);
    expect(narrowMount.querySelector("[data-session-open-tab='s1']")).not.toBeNull();

    act(() => rowRoot?.unmount());
    rowContainer?.remove();

    const wideMount = mountRow(true, 1400);
    expect(wideMount.querySelector("[data-session-open-tab='s1']")).toBeNull();
  });
});
