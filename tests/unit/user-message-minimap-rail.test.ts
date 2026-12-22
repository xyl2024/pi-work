// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserMessageMinimap } from "@/components/chat/UserMessageMinimap";
import { I18nProvider } from "@/hooks/useI18n";
import type { UserMessageMinimapItem } from "@/lib/shared/user-message-minimap";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function items(...previews: UserMessageMinimapItem["preview"][]): UserMessageMinimapItem[] {
  return previews.map((preview, index) => ({
    id: `entry-${index}`,
    visibleIndex: index * 2,
    preview,
  }));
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

describe("UserMessageMinimap clicks", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  async function mount(railItems: UserMessageMinimapItem[], onSelect: (item: UserMessageMinimapItem) => void) {
    await act(async () => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(UserMessageMinimap, {
            items: railItems,
            ready: true,
            narrow: false,
            onSelect,
            activeVisibleIndex: null,
          }),
        ),
      );
    });
  }

  function tick(itemId: string): HTMLElement {
    const element = host.querySelector<HTMLElement>(`[data-minimap-item-id="${itemId}"]`);
    if (!element) throw new Error(`missing tick ${itemId}`);
    return element;
  }

  it("reports the clicked item with its visible index", async () => {
    const railItems = items({ kind: "text", text: "first" }, { kind: "text", text: "second" });
    const onSelect = vi.fn();
    await mount(railItems, onSelect);

    await act(async () => {
      tick("entry-1").click();
    });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(railItems[1]);
  });

  it("keeps every tick clickable independently", async () => {
    const railItems = items({ kind: "text", text: "first" }, { kind: "text", text: "second" });
    const onSelect = vi.fn();
    await mount(railItems, onSelect);

    await act(async () => {
      tick("entry-0").click();
      tick("entry-1").click();
    });

    expect(onSelect.mock.calls.map(([item]) => item)).toEqual([railItems[0], railItems[1]]);
  });
});

interface ViewportGeometry {
  clientHeight: number;
  scrollHeight: number;
  scrollTop: number;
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

describe("UserMessageMinimap overflow fades", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  async function mountLongRail(): Promise<HTMLElement> {
    const railItems = items(
      ...Array.from({ length: 30 }, (_, index) => ({ kind: "text" as const, text: `q${index}` })),
    );
    await act(async () => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(UserMessageMinimap, {
            items: railItems,
            ready: true,
            narrow: false,
            onSelect: () => {},
            activeVisibleIndex: null,
          }),
        ),
      );
    });
    const viewport = host.querySelector<HTMLElement>("[data-minimap-viewport]");
    if (!viewport) throw new Error("missing minimap viewport");
    return viewport;
  }

  function fade(edge: "top" | "bottom"): Element | null {
    return host.querySelector(`[data-minimap-fade="${edge}"]`);
  }

  async function measure(viewport: HTMLElement, geometry: ViewportGeometry): Promise<void> {
    setViewportGeometry(viewport, geometry);
    await act(async () => {
      viewport.dispatchEvent(new Event("scroll"));
    });
  }

  it("hides the scrollbar on the overflow viewport", async () => {
    const viewport = await mountLongRail();

    expect(viewport.hasAttribute("data-hide-v-scrollbar")).toBe(true);
  });

  it("shows no fade when every tick fits", async () => {
    const viewport = await mountLongRail();

    await measure(viewport, { clientHeight: 300, scrollHeight: 300, scrollTop: 0 });

    expect(fade("top")).toBeNull();
    expect(fade("bottom")).toBeNull();
  });

  it("fades the bottom edge at the top of an overflowing rail", async () => {
    const viewport = await mountLongRail();

    await measure(viewport, { clientHeight: 120, scrollHeight: 400, scrollTop: 0 });

    expect(fade("top")).toBeNull();
    expect(fade("bottom")).not.toBeNull();
  });

  it("fades both edges while scrolled through the middle", async () => {
    const viewport = await mountLongRail();

    await measure(viewport, { clientHeight: 120, scrollHeight: 400, scrollTop: 140 });

    expect(fade("top")).not.toBeNull();
    expect(fade("bottom")).not.toBeNull();
  });

  it("fades the top edge at the end of an overflowing rail", async () => {
    const viewport = await mountLongRail();

    await measure(viewport, { clientHeight: 120, scrollHeight: 400, scrollTop: 280 });

    expect(fade("top")).not.toBeNull();
    expect(fade("bottom")).toBeNull();
  });
});

describe("UserMessageMinimap auto centering", () => {
  let host: HTMLDivElement;
  let root: Root;
  let railItems: UserMessageMinimapItem[];

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    railItems = items(...Array.from({ length: 30 }, (_, index) => ({ kind: "text" as const, text: `q${index}` })));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  function tick(itemId: string): HTMLElement {
    const element = host.querySelector<HTMLElement>(`[data-minimap-item-id="${itemId}"]`);
    if (!element) throw new Error(`missing tick ${itemId}`);
    return element;
  }

  function nav(): HTMLElement {
    const element = host.querySelector<HTMLElement>("[data-user-message-minimap]");
    if (!element) throw new Error("missing minimap rail");
    return element;
  }

  async function renderRail(
    activeVisibleIndex: number | null,
    onSelect: (item: UserMessageMinimapItem) => void = () => {},
  ): Promise<void> {
    await act(async () => {
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(UserMessageMinimap, {
            items: railItems,
            ready: true,
            narrow: false,
            onSelect,
            activeVisibleIndex,
          }),
        ),
      );
    });
  }

  function geometry(clientHeight: number, scrollHeight: number): ViewportGeometry {
    return { clientHeight, scrollHeight, scrollTop: 0 };
  }

  function placeTick(itemId: string, viewport: HTMLElement, itemTop: number): void {
    const element = tick(itemId);
    element.getBoundingClientRect = () => {
      const top = viewport.getBoundingClientRect().top + itemTop - viewport.scrollTop;
      return { top, bottom: top + 8, height: 8 } as DOMRect;
    };
  }

  async function prepare(
    activeVisibleIndex: number | null,
    options: { clientHeight?: number; scrollHeight?: number; motionReduce?: boolean } = {},
  ): Promise<{ viewport: HTMLElement; geometry: ViewportGeometry; scrollCalls: ScrollToOptions[] }> {
    if (options.motionReduce) {
      vi.stubGlobal("matchMedia", ((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      })) as unknown as typeof window.matchMedia);
    }
    await renderRail(activeVisibleIndex);
    const viewport = host.querySelector<HTMLElement>("[data-minimap-viewport]");
    if (!viewport) throw new Error("missing minimap viewport");
    const box = geometry(options.clientHeight ?? 120, options.scrollHeight ?? 400);
    setViewportGeometry(viewport, box);
    const scrollCalls: ScrollToOptions[] = [];
    viewport.scrollTo = ((opts: ScrollToOptions) => scrollCalls.push(opts)) as typeof viewport.scrollTo;
    await act(async () => {
      viewport.dispatchEvent(new Event("scroll"));
    });
    return { viewport, geometry: box, scrollCalls };
  }

  it("centers the active tick in the rail when it changes", async () => {
    const { viewport, scrollCalls } = await prepare(null);
    placeTick("entry-1", viewport, 220);

    await renderRail(2);

    expect(scrollCalls).toEqual([{ top: 164, behavior: "smooth" }]);
  });

  it("does not scroll when every tick fits", async () => {
    const { viewport, scrollCalls } = await prepare(null, { clientHeight: 300, scrollHeight: 300 });
    placeTick("entry-1", viewport, 100);

    await renderRail(2);

    expect(scrollCalls).toEqual([]);
  });

  it("scrolls without animation under reduced motion", async () => {
    const { viewport, scrollCalls } = await prepare(null, { motionReduce: true });
    placeTick("entry-1", viewport, 220);

    await renderRail(2);

    expect(scrollCalls).toEqual([{ top: 164, behavior: "auto" }]);
  });

  it("pauses auto centering while the pointer is inside the rail and resumes after it leaves", async () => {
    const { viewport, scrollCalls } = await prepare(null);
    placeTick("entry-1", viewport, 220);

    await act(async () => {
      nav().dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    });
    await renderRail(2);
    expect(scrollCalls).toEqual([]);

    await act(async () => {
      nav().dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
    });
    expect(scrollCalls).toEqual([{ top: 164, behavior: "smooth" }]);
  });

  it("pauses auto centering while a tick holds focus and resumes after blur", async () => {
    const { viewport, scrollCalls } = await prepare(null);
    placeTick("entry-1", viewport, 220);

    await act(async () => {
      tick("entry-0").focus();
    });
    await renderRail(2);
    expect(scrollCalls).toEqual([]);

    await act(async () => {
      tick("entry-0").blur();
    });
    expect(scrollCalls).toEqual([{ top: 164, behavior: "smooth" }]);
  });

  it("keeps the active tick and leaves auto centering alone when the user scrolls the rail", async () => {
    const { viewport, geometry, scrollCalls } = await prepare(null);
    placeTick("entry-1", viewport, 220);
    const onSelect = vi.fn();
    await renderRail(2, onSelect);
    expect(scrollCalls).toEqual([{ top: 164, behavior: "smooth" }]);

    geometry.scrollTop = 140;
    await act(async () => {
      viewport.dispatchEvent(new Event("scroll"));
    });

    expect(host.querySelector('[data-minimap-item-id="entry-1"]')?.getAttribute("data-state")).toBe("active");
    expect(scrollCalls).toEqual([{ top: 164, behavior: "smooth" }]);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
