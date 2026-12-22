// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UserMessageMinimap } from "@/components/chat/UserMessageMinimap";
import { I18nProvider } from "@/hooks/useI18n";
import type { UserMessageMinimapItem } from "@/lib/shared/user-message-minimap";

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
