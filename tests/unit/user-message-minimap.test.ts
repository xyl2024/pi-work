import { describe, expect, it } from "vitest";
import { buildChatTimeline, type ChatTimelineInput } from "@/lib/shared/chat-timeline";
import {
  formatUserMessageMinimapPreview,
  projectUserMessageMinimapItems,
  resolveActiveUserMessageMinimapItem,
  resolveUserMessageMinimapOverflow,
  USER_MESSAGE_MINIMAP_PREVIEW_LIMIT,
  USER_MESSAGE_MINIMAP_READING_LINE_PX,
  USER_MESSAGE_MINIMAP_READING_LINE_RATIO,
  userMessageMinimapCenteredScrollTop,
  userMessageMinimapReadingLine,
  type UserMessageMinimapItem,
  type UserMessageMinimapRow,
} from "@/lib/shared/user-message-minimap";
import type { AgentMessage, AssistantMessage, ImageContent, ToolResultMessage, UserMessage } from "@/lib/shared/types";

const image = (data: string): ImageContent => ({
  type: "image",
  source: { type: "base64", media_type: "image/png", data },
});

function user(content: UserMessage["content"]): AgentMessage {
  return { role: "user", content };
}

function assistant(text: string): AgentMessage {
  return { role: "assistant", content: [{ type: "text", text }], model: "m", provider: "p" } as AssistantMessage;
}

function toolResult(): AgentMessage {
  return {
    role: "toolResult",
    toolCallId: "call-1",
    content: [{ type: "text", text: "tool output" }],
  } as ToolResultMessage;
}

function input(messages: AgentMessage[], entryIds?: string[]): ChatTimelineInput {
  const ids = entryIds ?? messages.map((_, index) => `entry-${index}`);
  return { messages, entryIds: ids, entryTimestamps: messages.map(() => undefined) };
}

function project(input: ChatTimelineInput): UserMessageMinimapItem[] {
  return projectUserMessageMinimapItems(buildChatTimeline(input), input.entryIds);
}

function previewText(item: UserMessageMinimapItem): string | null {
  return item.preview.kind === "text" ? item.preview.text : null;
}

describe("projectUserMessageMinimapItems", () => {
  it("returns nothing for an empty session", () => {
    expect(project(input([]))).toEqual([]);
  });

  it("returns nothing when no user message is visible", () => {
    expect(project(input([assistant("hello"), toolResult()]))).toEqual([]);
  });

  it("projects a single user message", () => {
    const items = project(input([user("only one")]));

    expect(items).toEqual([{ id: "entry-0", visibleIndex: 0, preview: { kind: "text", text: "only one" } }]);
  });

  it("keeps only user messages, in order, with their visible indices and entry ids", () => {
    const items = project(
      input([user("first"), assistant("reply"), toolResult(), user("second"), assistant("reply 2")]),
    );

    expect(items).toEqual([
      { id: "entry-0", visibleIndex: 0, preview: { kind: "text", text: "first" } },
      { id: "entry-3", visibleIndex: 2, preview: { kind: "text", text: "second" } },
    ]);
  });

  it("covers every visible user message regardless of the rendered window", () => {
    const messages: AgentMessage[] = [];
    for (let i = 0; i < 12; i++) {
      messages.push(user(`question ${i}`), assistant(`answer ${i}`));
    }

    const items = project(input(messages));

    expect(items.map((item) => item.id)).toEqual(Array.from({ length: 12 }, (_, index) => `entry-${index * 2}`));
    expect(items.map((item) => item.visibleIndex)).toEqual(Array.from({ length: 12 }, (_, index) => index * 2));
  });

  it("strips the steer and followup turn prefixes from the preview", () => {
    const items = project(input([user("[steer] stop that"), user("[followup] what next")]));

    expect(items.map(previewText)).toEqual(["stop that", "what next"]);
  });

  it("replaces a skill block with its skill label and the user text", () => {
    const items = project(
      input([
        user(
          '<skill name="grill-me" location="/skills/grill-me/SKILL.md">\nReferences are relative to /skills/grill-me.\n\nCall the Skill tool with "grilling".\n</skill>\n\n优化一下 minimap',
        ),
      ]),
    );

    expect(previewText(items[0])).toBe("skill:grill-me 优化一下 minimap");
  });

  it("lists every skill block label and skips the skill content", () => {
    const items = project(
      input([
        user(
          '<skill name="a" location="/a">\nbody a\n</skill>\n\n<skill name="b" location="/b">\nbody b\n</skill>\n\n做点事',
        ),
      ]),
    );

    expect(previewText(items[0])).toBe("skill:a skill:b 做点事");
  });

  it("shows only the skill label when the skill block has no user text", () => {
    const items = project(input([user('<skill name="grill-me" location="/s">\nbody\n</skill>')]));

    expect(previewText(items[0])).toBe("skill:grill-me");
  });

  it("replaces a skill command with its skill label and the user text", () => {
    const items = project(input([user("/skill:tdd 修一下这个问题")]));

    expect(previewText(items[0])).toBe("skill:tdd 修一下这个问题");
  });

  it("collapses whitespace in the preview", () => {
    const items = project(input([user("line one\n\n  line two\tline three")]));

    expect(previewText(items[0])).toBe("line one line two line three");
  });

  it("truncates a long preview to the limit with an ellipsis", () => {
    const items = project(input([user("a".repeat(USER_MESSAGE_MINIMAP_PREVIEW_LIMIT + 30))]));

    expect(previewText(items[0])).toBe(`${"a".repeat(USER_MESSAGE_MINIMAP_PREVIEW_LIMIT)}…`);
  });

  it("keeps a preview that fits the limit untouched", () => {
    const exact = "b".repeat(USER_MESSAGE_MINIMAP_PREVIEW_LIMIT);
    const items = project(input([user(exact)]));

    expect(previewText(items[0])).toBe(exact);
  });

  it("falls back to an image placeholder for a user message with only images", () => {
    const items = project(input([user("hello"), user([image("AAAA")])]));

    expect(items[1].preview).toEqual({ kind: "image", turn: 2 });
  });

  it("falls back to an empty placeholder for a user message with no text and no images", () => {
    const items = project(input([user(""), user("   \n ")]));

    expect(items.map((item) => item.preview)).toEqual([
      { kind: "empty", turn: 1 },
      { kind: "empty", turn: 2 },
    ]);
  });

  it("prefers text over images when a user message has both", () => {
    const items = project(input([user([{ type: "text", text: "see this" }, image("AAAA")])]));

    expect(items[0].preview).toEqual({ kind: "text", text: "see this" });
  });

  it("falls back to the visible index when an entry has no id", () => {
    const items = project(input([user("first"), user("second")], ["entry-a", ""]));

    expect(items.map((item) => item.id)).toEqual(["entry-a", "visible-1"]);
  });
});

describe("formatUserMessageMinimapPreview", () => {
  const t = (key: string, params?: Record<string, string | number>) => {
    let out = key;
    for (const [name, value] of Object.entries(params ?? {})) out = out.replace(`{${name}}`, String(value));
    return out;
  };

  it("returns the truncated text as-is", () => {
    expect(formatUserMessageMinimapPreview({ kind: "text", text: "truncated text" }, t)).toBe("truncated text");
  });

  it("renders the image placeholder with its turn number", () => {
    expect(formatUserMessageMinimapPreview({ kind: "image", turn: 3 }, t)).toBe("Image message 3");
  });

  it("renders the empty placeholder with its turn number", () => {
    expect(formatUserMessageMinimapPreview({ kind: "empty", turn: 4 }, t)).toBe("User message 4");
  });
});

function railItems(count: number): UserMessageMinimapItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `entry-${index * 2}`,
    visibleIndex: index * 2,
    preview: { kind: "text", text: `question ${index + 1}` },
  }));
}

function row(visibleIndex: number, top: number, height = 120): UserMessageMinimapRow {
  return { visibleIndex, top, bottom: top + height };
}

describe("userMessageMinimapReadingLine", () => {
  it("sits a fixed distance below the scroll top on tall viewports", () => {
    expect(userMessageMinimapReadingLine(900, 1000)).toBe(1000 + USER_MESSAGE_MINIMAP_READING_LINE_PX);
  });

  it("caps the distance by a share of the viewport height", () => {
    const clientHeight = 200;

    expect(userMessageMinimapReadingLine(clientHeight, 500)).toBe(
      500 + clientHeight * USER_MESSAGE_MINIMAP_READING_LINE_RATIO,
    );
  });
});

describe("resolveActiveUserMessageMinimapItem", () => {
  const items = railItems(3);
  const reading = (scrollTop: number, rows: UserMessageMinimapRow[], following = false) => ({
    scrollTop,
    clientHeight: 800,
    following,
    rows,
  });
  const line = (scrollTop: number) => scrollTop + USER_MESSAGE_MINIMAP_READING_LINE_PX;

  it("returns nothing without items or without rendered rows", () => {
    expect(resolveActiveUserMessageMinimapItem([], reading(0, [row(0, 0)]))).toBeNull();
    expect(resolveActiveUserMessageMinimapItem(railItems(2), reading(0, []))).toBeNull();
  });

  it("points at the last item while following the bottom, without reading row geometry", () => {
    expect(resolveActiveUserMessageMinimapItem(items, reading(0, [], true))).toBe(items[2]);
  });

  it("highlights the user message the reading line has already passed", () => {
    const rows = [row(0, 0), row(2, 900), row(4, 1800)];

    expect(resolveActiveUserMessageMinimapItem(items, reading(200, rows))).toBe(items[0]);
  });

  it("keeps the previous item until the line reaches the following row top", () => {
    const rows = [row(0, 0), row(2, 900), row(4, 1800)];

    expect(resolveActiveUserMessageMinimapItem(items, reading(800, rows))).toBe(items[0]);
    expect(
      resolveActiveUserMessageMinimapItem(items, reading(900 - USER_MESSAGE_MINIMAP_READING_LINE_PX - 1, rows)),
    ).toBe(items[0]);
  });

  it("switches to an item when the line reaches its row top", () => {
    const rows = [row(0, 0), row(2, 900), row(4, 1800)];

    expect(resolveActiveUserMessageMinimapItem(items, reading(900 - USER_MESSAGE_MINIMAP_READING_LINE_PX, rows))).toBe(
      items[1],
    );
    expect(resolveActiveUserMessageMinimapItem(items, reading(901 - USER_MESSAGE_MINIMAP_READING_LINE_PX, rows))).toBe(
      items[1],
    );
    expect(resolveActiveUserMessageMinimapItem(items, reading(1800 - USER_MESSAGE_MINIMAP_READING_LINE_PX, rows))).toBe(
      items[2],
    );
  });

  it("points at the first item while the line is above every row top", () => {
    const rows = [row(0, 300), row(2, 900), row(4, 1800)];

    expect(resolveActiveUserMessageMinimapItem(items, reading(0, rows))).toBe(items[0]);
  });

  it("keeps the last item once the line passes every row top", () => {
    const rows = [row(0, 0), row(2, 900), row(4, 1800)];

    expect(resolveActiveUserMessageMinimapItem(items, reading(5000, rows))).toBe(items[2]);
  });

  it("falls back to earlier unrendered items by their distance to the first rendered row", () => {
    const rows = [row(2, 900), row(4, 1800)];

    expect(resolveActiveUserMessageMinimapItem(items, reading(804, rows))).toBe(items[1]);
    expect(resolveActiveUserMessageMinimapItem(items, reading(700, rows))).toBe(items[0]);
  });

  it("falls back to later unrendered items by their distance to the last rendered row", () => {
    const rows = [row(0, 0), row(2, 500)];

    expect(resolveActiveUserMessageMinimapItem(items, reading(600, rows))).toBe(items[2]);
    expect(line(600)).toBe(696);
  });
});

describe("resolveUserMessageMinimapOverflow", () => {
  it("reports no overflow and no fades when the ticks fit", () => {
    expect(resolveUserMessageMinimapOverflow({ scrollTop: 0, clientHeight: 300, scrollHeight: 300 })).toEqual({
      overflowing: false,
      showTopFade: false,
      showBottomFade: false,
    });
    expect(resolveUserMessageMinimapOverflow({ scrollTop: 0, clientHeight: 0, scrollHeight: 0 }).overflowing).toBe(
      false,
    );
  });

  it("fades only the bottom edge at the top of an overflowing rail", () => {
    expect(resolveUserMessageMinimapOverflow({ scrollTop: 0, clientHeight: 120, scrollHeight: 400 })).toEqual({
      overflowing: true,
      showTopFade: false,
      showBottomFade: true,
    });
  });

  it("fades both edges while scrolled through the middle of an overflowing rail", () => {
    expect(resolveUserMessageMinimapOverflow({ scrollTop: 140, clientHeight: 120, scrollHeight: 400 })).toEqual({
      overflowing: true,
      showTopFade: true,
      showBottomFade: true,
    });
  });

  it("fades only the top edge at the end of an overflowing rail", () => {
    expect(resolveUserMessageMinimapOverflow({ scrollTop: 280, clientHeight: 120, scrollHeight: 400 })).toEqual({
      overflowing: true,
      showTopFade: true,
      showBottomFade: false,
    });
  });
});

describe("userMessageMinimapCenteredScrollTop", () => {
  it("centers the tick in the rail viewport", () => {
    expect(
      userMessageMinimapCenteredScrollTop({
        itemTop: 400,
        itemHeight: 100,
        clientHeight: 200,
        scrollHeight: 4000,
      }),
    ).toBe(350);
  });

  it("clamps to the start of the rail", () => {
    expect(
      userMessageMinimapCenteredScrollTop({
        itemTop: 0,
        itemHeight: 8,
        clientHeight: 200,
        scrollHeight: 4000,
      }),
    ).toBe(0);
  });

  it("clamps to the end of the rail", () => {
    expect(
      userMessageMinimapCenteredScrollTop({
        itemTop: 3900,
        itemHeight: 8,
        clientHeight: 200,
        scrollHeight: 4000,
      }),
    ).toBe(3800);
  });

  it("stays at the top when the ticks fit", () => {
    expect(
      userMessageMinimapCenteredScrollTop({
        itemTop: 100,
        itemHeight: 8,
        clientHeight: 200,
        scrollHeight: 200,
      }),
    ).toBe(0);
  });
});
