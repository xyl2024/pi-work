import { describe, expect, it } from "vitest";
import type { ChatTimelineInput } from "@/lib/shared/chat-timeline";
import {
  decideUserMessageMinimapJump,
  formatUserMessageMinimapPreview,
  projectUserMessageMinimapItems,
  USER_MESSAGE_MINIMAP_PREVIEW_LIMIT,
  type UserMessageMinimapItem,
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

function previewText(item: UserMessageMinimapItem): string | null {
  return item.preview.kind === "text" ? item.preview.text : null;
}

describe("projectUserMessageMinimapItems", () => {
  it("returns nothing for an empty session", () => {
    expect(projectUserMessageMinimapItems(input([]))).toEqual([]);
  });

  it("returns nothing when no user message is visible", () => {
    expect(projectUserMessageMinimapItems(input([assistant("hello"), toolResult()]))).toEqual([]);
  });

  it("projects a single user message", () => {
    const items = projectUserMessageMinimapItems(input([user("only one")]));

    expect(items).toEqual([{ id: "entry-0", visibleIndex: 0, preview: { kind: "text", text: "only one" } }]);
  });

  it("keeps only user messages, in order, with their visible indices and entry ids", () => {
    const items = projectUserMessageMinimapItems(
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

    const items = projectUserMessageMinimapItems(input(messages));

    expect(items.map((item) => item.id)).toEqual(Array.from({ length: 12 }, (_, index) => `entry-${index * 2}`));
    expect(items.map((item) => item.visibleIndex)).toEqual(Array.from({ length: 12 }, (_, index) => index * 2));
  });

  it("strips the steer and followup turn prefixes from the preview", () => {
    const items = projectUserMessageMinimapItems(input([user("[steer] stop that"), user("[followup] what next")]));

    expect(items.map(previewText)).toEqual(["stop that", "what next"]);
  });

  it("collapses whitespace in the preview", () => {
    const items = projectUserMessageMinimapItems(input([user("line one\n\n  line two\tline three")]));

    expect(previewText(items[0])).toBe("line one line two line three");
  });

  it("truncates a long preview to the limit with an ellipsis", () => {
    const items = projectUserMessageMinimapItems(input([user("a".repeat(USER_MESSAGE_MINIMAP_PREVIEW_LIMIT + 30))]));

    expect(previewText(items[0])).toBe(`${"a".repeat(USER_MESSAGE_MINIMAP_PREVIEW_LIMIT)}…`);
  });

  it("keeps a preview that fits the limit untouched", () => {
    const exact = "b".repeat(USER_MESSAGE_MINIMAP_PREVIEW_LIMIT);
    const items = projectUserMessageMinimapItems(input([user(exact)]));

    expect(previewText(items[0])).toBe(exact);
  });

  it("falls back to an image placeholder for a user message with only images", () => {
    const items = projectUserMessageMinimapItems(input([user("hello"), user([image("AAAA")])]));

    expect(items[1].preview).toEqual({ kind: "image", turn: 2 });
  });

  it("falls back to an empty placeholder for a user message with no text and no images", () => {
    const items = projectUserMessageMinimapItems(input([user(""), user("   \n ")]));

    expect(items.map((item) => item.preview)).toEqual([
      { kind: "empty", turn: 1 },
      { kind: "empty", turn: 2 },
    ]);
  });

  it("prefers text over images when a user message has both", () => {
    const items = projectUserMessageMinimapItems(input([user([{ type: "text", text: "see this" }, image("AAAA")])]));

    expect(items[0].preview).toEqual({ kind: "text", text: "see this" });
  });

  it("falls back to the visible index when an entry has no id", () => {
    const items = projectUserMessageMinimapItems(input([user("first"), user("second")], ["entry-a", ""]));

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

describe("decideUserMessageMinimapJump", () => {
  const items: UserMessageMinimapItem[] = [
    { id: "entry-0", visibleIndex: 0, preview: { kind: "text", text: "first" } },
    { id: "entry-2", visibleIndex: 2, preview: { kind: "text", text: "second" } },
  ];

  it("jumps to an item away from the reading position", () => {
    expect(decideUserMessageMinimapJump({ items, item: items[0], following: false, atLanding: false })).toBe("jump");
  });

  it("only highlights the item already at the landing position", () => {
    expect(decideUserMessageMinimapJump({ items, item: items[0], following: false, atLanding: true })).toBe(
      "highlight",
    );
  });

  it("only highlights the latest item while following the bottom", () => {
    expect(decideUserMessageMinimapJump({ items, item: items[1], following: true, atLanding: false })).toBe(
      "highlight",
    );
  });

  it("still jumps to an earlier item while following the bottom", () => {
    expect(decideUserMessageMinimapJump({ items, item: items[0], following: true, atLanding: false })).toBe("jump");
  });

  it("jumps when the session has no projected items", () => {
    expect(decideUserMessageMinimapJump({ items: [], item: items[0], following: true, atLanding: false })).toBe("jump");
  });
});
