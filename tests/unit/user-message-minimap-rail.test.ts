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
