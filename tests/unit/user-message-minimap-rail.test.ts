// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserMessageMinimap } from "@/components/chat/UserMessageMinimap";
import { HIGHLIGHT_DURATION_MS } from "@/components/chat/chat-window/hooks/useJumpHighlight";
import { I18nProvider } from "@/hooks/useI18n";
import type { UserMessageMinimapItem } from "@/lib/shared/user-message-minimap";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

function items(...previews: UserMessageMinimapItem["preview"][]): UserMessageMinimapItem[] {
  return previews.map((preview, index) => ({
    id: `entry-${index}`,
    visibleIndex: index * 2,
    preview,
  }));
}

function longItems(): UserMessageMinimapItem[] {
  return items(...Array.from({ length: 30 }, (_, index) => ({ kind: "text" as const, text: `q${index}` })));
}

function render(
  railItems: UserMessageMinimapItem[],
  options: { ready?: boolean; narrow?: boolean; activeVisibleIndex?: number | null } = {},
): string {
  return renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(UserMessageMinimap, {
        items: railItems,
        ready: options.ready ?? true,
        narrow: options.narrow ?? false,
        onSelect: () => {},
        activeVisibleIndex: options.activeVisibleIndex ?? null,
      }),
    ),
  );
}

function tickIds(html: string): string[] {
  return [...html.matchAll(/data-minimap-item-id="([^"]*)"/g)].map((match) => match[1]);
}

describe("UserMessageMinimap", () => {
  it("renders one tick per user message in order", () => {
    const html = render(
      items({ kind: "text", text: "first" }, { kind: "text", text: "second" }, { kind: "text", text: "third" }),
    );

    expect(tickIds(html)).toEqual(["entry-0", "entry-1", "entry-2"]);
  });

  it("exposes the visible index and idle state on each tick", () => {
    const html = render(items({ kind: "text", text: "first" }, { kind: "text", text: "second" }));

    expect(html).toContain('data-visible-index="0"');
    expect(html).toContain('data-visible-index="2"');
    expect(html).toContain('data-state="idle"');
  });

  it("labels the rail as a user message minimap", () => {
    const html = render(items({ kind: "text", text: "first" }, { kind: "text", text: "second" }));

    expect(html).toContain("data-user-message-minimap");
    expect(html).toContain('aria-label="User message minimap"');
  });

  it("gives each tick its preview as the accessible name", () => {
    const html = render(
      items({ kind: "text", text: "first question" }, { kind: "image", turn: 2 }, { kind: "empty", turn: 3 }),
    );

    expect(html).toContain('aria-label="first question"');
    expect(html).toContain('aria-label="Image message 2"');
    expect(html).toContain('aria-label="User message 3"');
  });

  it("renders nothing for a single user message", () => {
    expect(render(items({ kind: "text", text: "only one" }))).toBe("");
  });

  it("renders nothing before the session finishes initializing", () => {
    const html = render(items({ kind: "text", text: "first" }, { kind: "text", text: "second" }), { ready: false });

    expect(html).toBe("");
  });

  it("renders nothing in the narrow layout", () => {
    const html = render(items({ kind: "text", text: "first" }, { kind: "text", text: "second" }), { narrow: true });

    expect(html).toBe("");
  });

  it("marks only the active item with the active state", () => {
    const html = render(
      items({ kind: "text", text: "first" }, { kind: "text", text: "second" }, { kind: "text", text: "third" }),
      { activeVisibleIndex: 2 },
    );

    expect(html.match(/data-state="active"/g)).toHaveLength(1);
    expect(html).toMatch(/data-visible-index="2"\s+data-state="active"/);
    expect(html.match(/data-state="idle"/g)).toHaveLength(2);
  });
});

interface ViewportGeometry {
  clientHeight: number;
  scrollHeight: number;
  scrollTop: number;
}

interface MountOptions {
  activeVisibleIndex?: number | null;
  onSelect?: (item: UserMessageMinimapItem) => void;
  clientHeight?: number;
  scrollHeight?: number;
  motionReduce?: boolean;
}

let host: HTMLDivElement;
let root: Root;
let scrollCalls: ScrollToOptions[];
let box: ViewportGeometry | null;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  scrollCalls = [];
  box = null;
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function stubReducedMotion(): void {
  vi.stubGlobal("matchMedia", ((query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia);
}

function setViewportGeometry(viewport: HTMLElement, geometry: ViewportGeometry): void {
  Object.defineProperty(viewport, "clientHeight", { configurable: true, get: () => geometry.clientHeight });
  Object.defineProperty(viewport, "scrollHeight", { configurable: true, get: () => geometry.scrollHeight });
  Object.defineProperty(viewport, "scrollTop", {
    configurable: true,
    get: () => geometry.scrollTop,
    set: (value: number) => {
      geometry.scrollTop = value;
    },
  });
  viewport.getBoundingClientRect = () =>
    ({ top: 100, bottom: 100 + geometry.clientHeight, height: geometry.clientHeight }) as DOMRect;
}

async function mount(railItems: UserMessageMinimapItem[], options: MountOptions = {}): Promise<HTMLElement> {
  if (options.motionReduce) stubReducedMotion();
  await act(async () => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(UserMessageMinimap, {
          items: railItems,
          ready: true,
          narrow: false,
          onSelect: options.onSelect ?? (() => {}),
          activeVisibleIndex: options.activeVisibleIndex ?? null,
        }),
      ),
    );
  });
  const viewport = host.querySelector<HTMLElement>("[data-minimap-viewport]");
  if (!viewport) throw new Error("missing minimap viewport");
  if (options.clientHeight !== undefined || options.scrollHeight !== undefined) {
    box = { clientHeight: options.clientHeight ?? 120, scrollHeight: options.scrollHeight ?? 400, scrollTop: 0 };
    setViewportGeometry(viewport, box);
    viewport.scrollTo = ((opts: ScrollToOptions) => {
      scrollCalls.push(opts);
    }) as typeof viewport.scrollTo;
    await act(async () => {
      viewport.dispatchEvent(new Event("scroll"));
    });
  }
  return viewport;
}

function tick(itemId: string): HTMLButtonElement {
  const element = host.querySelector<HTMLButtonElement>(`[data-minimap-item-id="${itemId}"]`);
  if (!element) throw new Error(`missing tick ${itemId}`);
  return element;
}

function nav(): HTMLElement {
  const element = host.querySelector<HTMLElement>("[data-user-message-minimap]");
  if (!element) throw new Error("missing rail");
  return element;
}

function fade(edge: "top" | "bottom"): Element | null {
  return host.querySelector(`[data-minimap-fade="${edge}"]`);
}

function pointer(type: "pointerover" | "pointerout", target: Element, relatedTarget: EventTarget | null = null) {
  return act(async () => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget }));
  });
}

function keydown(target: Element, key: string) {
  return act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

async function measure(viewport: HTMLElement, geometry: ViewportGeometry): Promise<void> {
  setViewportGeometry(viewport, geometry);
  await act(async () => {
    viewport.dispatchEvent(new Event("scroll"));
  });
}

function placeTick(itemId: string, viewport: HTMLElement, itemTop: number): void {
  const element = tick(itemId);
  element.getBoundingClientRect = () => {
    const top = viewport.getBoundingClientRect().top + itemTop - viewport.scrollTop;
    return { top, bottom: top + 8, height: 8 } as DOMRect;
  };
}

function currentBox(): ViewportGeometry {
  if (!box) throw new Error("missing viewport geometry");
  return box;
}

describe("UserMessageMinimap clicks", () => {
  it("reports the clicked item with its visible index", async () => {
    const railItems = items({ kind: "text", text: "first" }, { kind: "text", text: "second" });
    const onSelect = vi.fn();
    await mount(railItems, { onSelect });

    await act(async () => {
      tick("entry-1").click();
    });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(railItems[1]);
  });

  it("keeps every tick clickable independently", async () => {
    const railItems = items({ kind: "text", text: "first" }, { kind: "text", text: "second" });
    const onSelect = vi.fn();
    await mount(railItems, { onSelect });

    await act(async () => {
      tick("entry-0").click();
      tick("entry-1").click();
    });

    expect(onSelect.mock.calls.map(([item]) => item)).toEqual([railItems[0], railItems[1]]);
  });
});

describe("UserMessageMinimap previews and keyboard", () => {
  function tooltipText(): string | null {
    return document.body.querySelector('[role="tooltip"]')?.textContent ?? null;
  }

  it("shows the preview text immediately when hovering a tick", async () => {
    await mount(items({ kind: "text", text: "first question" }, { kind: "text", text: "second question" }));

    await pointer("pointerover", tick("entry-1"));

    expect(tooltipText()).toBe("second question");
  });

  it("shows image and empty placeholders in the preview", async () => {
    await mount(items({ kind: "image", turn: 2 }, { kind: "empty", turn: 3 }));

    await pointer("pointerover", tick("entry-0"));
    expect(tooltipText()).toBe("Image message 2");

    await pointer("pointerout", tick("entry-0"));
    await pointer("pointerover", tick("entry-1"));
    expect(tooltipText()).toBe("User message 3");
  });

  it("shows the preview when a tick receives keyboard focus", async () => {
    await mount(items({ kind: "text", text: "first question" }, { kind: "text", text: "second question" }));

    await act(async () => tick("entry-0").focus());

    expect(tooltipText()).toBe("first question");
  });

  it("drops the clicked preview once the pointer leaves the tick", async () => {
    await mount(items({ kind: "text", text: "first question" }, { kind: "text", text: "second question" }));

    await pointer("pointerover", tick("entry-1"));
    await act(async () => tick("entry-1").focus());
    await act(async () => {
      tick("entry-1").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });

    expect(tooltipText()).toBe("second question");

    await pointer("pointerout", tick("entry-1"));

    expect(tooltipText()).toBeNull();
  });

  it("keeps the preview after selecting with the keyboard", async () => {
    await mount(items({ kind: "text", text: "first question" }, { kind: "text", text: "second question" }));

    await act(async () => tick("entry-0").focus());
    await keydown(tick("entry-0"), "Enter");

    expect(tooltipText()).toBe("first question");
  });

  it("keeps the hovered preview when the active item changes without pointer movement", async () => {
    const railItems = items({ kind: "text", text: "first question" }, { kind: "text", text: "second question" });
    await mount(railItems, { activeVisibleIndex: 0 });

    await pointer("pointerover", tick("entry-0"));
    await mount(railItems, { activeVisibleIndex: 2 });

    expect(tooltipText()).toBe("first question");
  });

  it("exposes a single tab stop across the whole rail", async () => {
    await mount(
      items({ kind: "text", text: "first" }, { kind: "text", text: "second" }, { kind: "text", text: "third" }),
      { activeVisibleIndex: 2 },
    );

    const tabbable = [...host.querySelectorAll<HTMLButtonElement>("[data-minimap-item-id]")].filter(
      (element) => element.tabIndex === 0,
    );

    expect(tabbable).toHaveLength(1);
    expect(tabbable[0].dataset.minimapItemId).toBe("entry-1");
  });

  it("moves focus and preview with the arrow keys", async () => {
    await mount(
      items(
        { kind: "text", text: "first question" },
        { kind: "text", text: "second question" },
        { kind: "empty", turn: 3 },
      ),
    );

    await act(async () => tick("entry-0").focus());
    await keydown(tick("entry-0"), "ArrowDown");

    expect(document.activeElement).toBe(tick("entry-1"));
    expect(tooltipText()).toBe("second question");

    await keydown(tick("entry-1"), "ArrowDown");
    expect(document.activeElement).toBe(tick("entry-2"));
    expect(tooltipText()).toBe("User message 3");

    await keydown(tick("entry-2"), "ArrowUp");
    expect(document.activeElement).toBe(tick("entry-1"));
    expect(tooltipText()).toBe("second question");
  });

  it("keeps the roving tab stop on the focused tick", async () => {
    await mount(items({ kind: "text", text: "first" }, { kind: "text", text: "second" }));

    await act(async () => tick("entry-0").focus());
    await keydown(tick("entry-0"), "ArrowDown");

    expect(tick("entry-1").tabIndex).toBe(0);
    expect(tick("entry-0").tabIndex).toBe(-1);
  });

  it("selects the focused item with Enter and Space", async () => {
    const railItems = items({ kind: "text", text: "first" }, { kind: "text", text: "second" });
    const onSelect = vi.fn();
    await mount(railItems, { onSelect });

    await act(async () => tick("entry-1").focus());
    await keydown(tick("entry-1"), "Enter");
    await keydown(tick("entry-1"), " ");

    expect(onSelect.mock.calls.map(([item]) => item)).toEqual([railItems[1], railItems[1]]);
  });

  it("marks the rail occupied while the pointer or a tick holds focus", async () => {
    await mount(items({ kind: "text", text: "first" }, { kind: "text", text: "second" }));

    expect(nav().dataset.occupied).toBe("false");
    await pointer("pointerover", nav());
    expect(nav().dataset.occupied).toBe("true");
    await pointer("pointerout", nav());
    expect(nav().dataset.occupied).toBe("false");
    await act(async () => tick("entry-0").focus());
    expect(nav().dataset.occupied).toBe("true");
    await act(async () => tick("entry-0").blur());
    expect(nav().dataset.occupied).toBe("false");
  });

  it("marks a tick as jumping after selecting another item until the highlight ends", async () => {
    vi.useFakeTimers();
    try {
      const railItems = items({ kind: "text", text: "first" }, { kind: "text", text: "second" });
      await mount(railItems, { activeVisibleIndex: 0 });

      await act(async () => {
        tick("entry-1").click();
      });
      expect(tick("entry-1").dataset.state).toBe("jumping");
      expect(tick("entry-0").dataset.state).toBe("active");

      await act(async () => {
        vi.advanceTimersByTime(HIGHLIGHT_DURATION_MS);
      });
      expect(tick("entry-1").dataset.state).toBe("idle");
    } finally {
      vi.useRealTimers();
    }
  });

  it("marks the current tick as jumping when it is selected and returns to active", async () => {
    vi.useFakeTimers();
    try {
      const railItems = items({ kind: "text", text: "first" }, { kind: "text", text: "second" });
      const onSelect = vi.fn();
      await mount(railItems, { activeVisibleIndex: 0, onSelect });

      await act(async () => {
        tick("entry-0").click();
      });

      expect(onSelect).toHaveBeenCalledWith(railItems[0]);
      expect(tick("entry-0").dataset.state).toBe("jumping");
      expect(tick("entry-1").dataset.state).toBe("idle");

      await act(async () => {
        vi.advanceTimersByTime(HIGHLIGHT_DURATION_MS);
      });
      expect(tick("entry-0").dataset.state).toBe("active");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("UserMessageMinimap overflow fades", () => {
  it("hides the scrollbar on the overflow viewport", async () => {
    const viewport = await mount(longItems());

    expect(viewport.hasAttribute("data-hide-v-scrollbar")).toBe(true);
  });

  it("shows no fade when every tick fits", async () => {
    const viewport = await mount(longItems());

    await measure(viewport, { clientHeight: 300, scrollHeight: 300, scrollTop: 0 });

    expect(fade("top")).toBeNull();
    expect(fade("bottom")).toBeNull();
  });

  it("fades the bottom edge at the top of an overflowing rail", async () => {
    const viewport = await mount(longItems());

    await measure(viewport, { clientHeight: 120, scrollHeight: 400, scrollTop: 0 });

    expect(fade("top")).toBeNull();
    expect(fade("bottom")).not.toBeNull();
  });

  it("fades both edges while scrolled through the middle", async () => {
    const viewport = await mount(longItems());

    await measure(viewport, { clientHeight: 120, scrollHeight: 400, scrollTop: 140 });

    expect(fade("top")).not.toBeNull();
    expect(fade("bottom")).not.toBeNull();
  });

  it("fades the top edge at the end of an overflowing rail", async () => {
    const viewport = await mount(longItems());

    await measure(viewport, { clientHeight: 120, scrollHeight: 400, scrollTop: 280 });

    expect(fade("top")).not.toBeNull();
    expect(fade("bottom")).toBeNull();
  });
});

describe("UserMessageMinimap auto centering", () => {
  it("centers the active tick in the rail when it changes", async () => {
    const railItems = longItems();
    const viewport = await mount(railItems, { clientHeight: 120, scrollHeight: 400 });
    placeTick("entry-1", viewport, 220);

    await mount(railItems, { activeVisibleIndex: 2 });

    expect(scrollCalls).toEqual([{ top: 164, behavior: "smooth" }]);
  });

  it("does not scroll when every tick fits", async () => {
    const railItems = longItems();
    const viewport = await mount(railItems, { clientHeight: 300, scrollHeight: 300 });
    placeTick("entry-1", viewport, 100);

    await mount(railItems, { activeVisibleIndex: 2 });

    expect(scrollCalls).toEqual([]);
  });

  it("scrolls without animation under reduced motion", async () => {
    const railItems = longItems();
    const viewport = await mount(railItems, { clientHeight: 120, scrollHeight: 400, motionReduce: true });
    placeTick("entry-1", viewport, 220);

    await mount(railItems, { activeVisibleIndex: 2 });

    expect(scrollCalls).toEqual([{ top: 164, behavior: "auto" }]);
  });

  it("pauses auto centering while the pointer is inside the rail and resumes after it leaves", async () => {
    const railItems = longItems();
    const viewport = await mount(railItems, { clientHeight: 120, scrollHeight: 400 });
    placeTick("entry-1", viewport, 220);

    await pointer("pointerover", nav());
    await mount(railItems, { activeVisibleIndex: 2 });
    expect(scrollCalls).toEqual([]);

    await pointer("pointerout", nav(), document.body);
    expect(scrollCalls).toEqual([{ top: 164, behavior: "smooth" }]);
  });

  it("pauses auto centering while a tick holds focus and resumes after blur", async () => {
    const railItems = longItems();
    const viewport = await mount(railItems, { clientHeight: 120, scrollHeight: 400 });
    placeTick("entry-1", viewport, 220);

    await act(async () => {
      tick("entry-0").focus();
    });
    await mount(railItems, { activeVisibleIndex: 2 });
    expect(scrollCalls).toEqual([]);

    await act(async () => {
      tick("entry-0").blur();
    });
    expect(scrollCalls).toEqual([{ top: 164, behavior: "smooth" }]);
  });

  it("keeps the active tick and leaves auto centering alone when the user scrolls the rail", async () => {
    const railItems = longItems();
    const viewport = await mount(railItems, { clientHeight: 120, scrollHeight: 400 });
    placeTick("entry-1", viewport, 220);
    const onSelect = vi.fn();
    await mount(railItems, { activeVisibleIndex: 2, onSelect });
    expect(scrollCalls).toEqual([{ top: 164, behavior: "smooth" }]);

    currentBox().scrollTop = 140;
    await act(async () => {
      viewport.dispatchEvent(new Event("scroll"));
    });

    expect(host.querySelector('[data-minimap-item-id="entry-1"]')?.getAttribute("data-state")).toBe("active");
    expect(scrollCalls).toEqual([{ top: 164, behavior: "smooth" }]);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
