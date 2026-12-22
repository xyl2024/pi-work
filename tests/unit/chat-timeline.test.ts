import { describe, expect, it } from "vitest";
import type {
  AgentMessage,
  AssistantMessage,
  ChangeMarker,
  CompactionPoint,
  SystemPromptChange,
  ToolResultMessage,
  UserMessage,
} from "@/lib/shared/types";
import type { SystemPromptChangeEntryData } from "@/lib/shared/system-prompt-change";
import {
  buildChatTimeline,
  buildTimelineDividers,
  decideSearchJump,
  indexToolResults,
  isVisibleChatMessage,
  modelRetryRecordsByVisible,
  partitionTimelineDividers,
  systemPromptRecordsByVisible,
  systemPromptRecordsInSessionRange,
} from "@/lib/shared/chat-timeline";
import type { ModelRetry } from "@/lib/shared/model-retry";

const user = (text: string): UserMessage => ({ role: "user", content: text });

const assistant = (blocks: AssistantMessage["content"]): AssistantMessage => ({
  role: "assistant",
  content: blocks,
  model: "test-model",
  provider: "test-provider",
});

const toolCall = (toolCallId: string) => ({
  type: "toolCall" as const,
  toolCallId,
  toolName: "read",
  input: { path: "/tmp/a.ts" },
});

const toolResult = (toolCallId: string): ToolResultMessage => ({
  role: "toolResult",
  toolCallId,
  content: [{ type: "text", text: "ok" }],
});

function timelineOf(messages: AgentMessage[], entryIds?: string[]) {
  return buildChatTimeline({
    messages,
    entryIds: entryIds ?? messages.map((_, i) => `entry-${i}`),
    entryTimestamps: messages.map((_, i) => 1000 + i),
  });
}

describe("isVisibleChatMessage", () => {
  it("keeps user and assistant messages", () => {
    expect(isVisibleChatMessage(user("hi"))).toBe(true);
    expect(isVisibleChatMessage(assistant([{ type: "text", text: "hello" }]))).toBe(true);
  });

  it("drops tool results and custom messages", () => {
    expect(isVisibleChatMessage(toolResult("call-1"))).toBe(false);
    expect(isVisibleChatMessage({ role: "custom", customType: "note", content: "x", display: false })).toBe(false);
  });
});

describe("buildChatTimeline visible messages", () => {
  it("keeps only user / assistant rows, in session order", () => {
    const messages: AgentMessage[] = [user("one"), assistant([toolCall("call-1")]), toolResult("call-1"), user("two")];
    const timeline = timelineOf(messages);
    expect(timeline.visibleCount).toBe(3);
    expect(timeline.visibleMessages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(timeline.visibleMessages[0]).toBe(messages[0]);
    expect(timeline.visibleMessages[1]).toBe(messages[1]);
    expect(timeline.visibleMessages[2]).toBe(messages[3]);
  });

  it("is empty for an empty conversation", () => {
    const timeline = timelineOf([]);
    expect(timeline.visibleCount).toBe(0);
    expect(timeline.visibleMessages).toEqual([]);
  });
});

describe("buildChatTimeline session ↔ visible index", () => {
  const messages: AgentMessage[] = [user("one"), assistant([toolCall("call-1")]), toolResult("call-1"), user("two")];

  it("maps session indices forward", () => {
    const timeline = timelineOf(messages);
    expect(timeline.visibleIndexOfSession(0)).toBe(0);
    expect(timeline.visibleIndexOfSession(1)).toBe(1);
    expect(timeline.visibleIndexOfSession(3)).toBe(2);
  });

  it("resolves an invisible session entry to the following visible message", () => {
    const timeline = timelineOf(messages);
    expect(timeline.visibleIndexOfSession(2)).toBe(2);
  });

  it("clamps session indices at or past the end", () => {
    const timeline = timelineOf(messages);
    expect(timeline.visibleIndexOfSession(4)).toBe(3);
    expect(timeline.visibleIndexOfSession(99)).toBe(3);
    expect(timeline.visibleIndexOfSession(-1)).toBe(0);
  });

  it("maps visible indices back to session indices", () => {
    const timeline = timelineOf(messages);
    expect(timeline.sessionIndexOfVisible(0)).toBe(0);
    expect(timeline.sessionIndexOfVisible(1)).toBe(1);
    expect(timeline.sessionIndexOfVisible(2)).toBe(3);
    expect(timeline.sessionIndexOfVisible(3)).toBeNull();
    expect(timeline.sessionIndexOfVisible(-1)).toBeNull();
  });

  it("round-trips a visible session index through both directions", () => {
    const timeline = timelineOf(messages);
    for (const visibleIndex of [0, 1, 2]) {
      const sessionIndex = timeline.sessionIndexOfVisible(visibleIndex);
      expect(sessionIndex).not.toBeNull();
      expect(timeline.visibleIndexOfSession(sessionIndex as number)).toBe(visibleIndex);
    }
  });

  it("resolves an entry id to its visible index, and unknown ids to null", () => {
    const timeline = timelineOf(messages, ["e0", "e1", "e2", "e3"]);
    expect(timeline.visibleIndexOfEntry("e0")).toBe(0);
    expect(timeline.visibleIndexOfEntry("e2")).toBe(2);
    expect(timeline.visibleIndexOfEntry("e3")).toBe(2);
    expect(timeline.visibleIndexOfEntry("missing")).toBeNull();
  });
});

describe("buildChatTimeline tool call mapping", () => {
  it("maps each tool call id to the visible index of its assistant message", () => {
    const messages: AgentMessage[] = [
      user("one"),
      assistant([toolCall("call-a"), { type: "text", text: "then" }, toolCall("call-b")]),
      toolResult("call-a"),
      user("two"),
      assistant([toolCall("call-c")]),
    ];
    const timeline = timelineOf(messages);
    expect(timeline.toolCallVisibleIndices.get("call-a")).toBe(1);
    expect(timeline.toolCallVisibleIndices.get("call-b")).toBe(1);
    expect(timeline.toolCallVisibleIndices.get("call-c")).toBe(3);
    expect(timeline.toolCallVisibleIndices.get("unknown")).toBeUndefined();
  });

  it("ignores tool calls on non-assistant messages", () => {
    const timeline = timelineOf([user("one"), toolResult("call-a")]);
    expect(timeline.toolCallVisibleIndices.size).toBe(0);
  });
});

describe("indexToolResults", () => {
  it("keeps the last result for a repeated tool call id", () => {
    const messages: AgentMessage[] = [toolResult("call-a"), toolResult("call-a")];
    const map = indexToolResults(messages);
    expect(map.size).toBe(1);
    expect(map.get("call-a")).toBe(messages[1]);
  });

  it("ignores non-tool-result messages", () => {
    expect(indexToolResults([user("one"), assistant([toolCall("call-a")])]).size).toBe(0);
  });
});

describe("decideSearchJump", () => {
  const messages: AgentMessage[] = [user("one"), assistant([toolCall("call-a")]), toolResult("call-a"), user("two")];
  const timeline = timelineOf(messages, ["e0", "e1", "e2", "e3"]);

  it("skips when nothing is pending", () => {
    expect(decideSearchJump(timeline, null)).toEqual({ kind: "skip" });
  });

  it("skips an entry this timeline does not know", () => {
    expect(decideSearchJump(timeline, "missing")).toEqual({ kind: "skip" });
  });

  it("resolves a matched entry to its visible index", () => {
    expect(decideSearchJump(timeline, "e3")).toEqual({
      kind: "jump",
      entryId: "e3",
      visibleIndex: 2,
    });
  });

  it("resolves a matched invisible entry to the following visible message", () => {
    expect(decideSearchJump(timeline, "e2")).toEqual({
      kind: "jump",
      entryId: "e2",
      visibleIndex: 2,
    });
  });
});

describe("buildTimelineDividers", () => {
  const messages: AgentMessage[] = [user("one"), assistant([toolCall("call-a")]), toolResult("call-a"), user("two")];
  const timeline = timelineOf(messages, ["e0", "e1", "e2", "e3"]);
  const entryIds = ["e0", "e1", "e2", "e3"];
  const compaction = (entryId: string, beforeMessageEntryId?: string): CompactionPoint => ({
    entryId,
    tokensBefore: 1000,
    summary: "summary",
    beforeMessageEntryId,
    timestamp: "2026-01-02T03:00:00.000Z",
  });
  const modelChange = (entryId: string, beforeMessageEntryId?: string): ChangeMarker => ({
    entryId,
    kind: "model",
    provider: "anthropic",
    modelId: "claude-x",
    beforeMessageEntryId,
    timestamp: "2026-01-02T03:00:01.000Z",
  });
  const thinkingChange = (entryId: string, beforeMessageEntryId?: string): ChangeMarker => ({
    entryId,
    kind: "thinking_level",
    thinkingLevel: "high",
    beforeMessageEntryId,
    timestamp: "2026-01-02T03:00:02.000Z",
  });

  it("places a change marker before the visible message it anchors to", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      changeMarkers: [modelChange("mc1", "e1")],
    });
    expect(dividers.beforeVisible.get(1)?.map((d) => d.kind)).toEqual(["change"]);
    expect(dividers.beforeVisible.get(1)?.[0]).toEqual({ kind: "change", marker: modelChange("mc1", "e1") });
  });

  it("places a thinking-level change marker before the visible message it anchors to", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      changeMarkers: [thinkingChange("tl1", "e3")],
    });
    expect(dividers.beforeVisible.get(2)?.[0]).toEqual({ kind: "change", marker: thinkingChange("tl1", "e3") });
  });

  it("orders compaction before change at the same visible index", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      compactionPoints: [compaction("c1", "e3")],
      changeMarkers: [modelChange("mc1", "e3")],
    });
    expect(dividers.beforeVisible.get(2)?.map((d) => d.kind)).toEqual(["compaction", "change"]);
  });

  it("keeps both change kinds in order after compaction at the same visible index", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      compactionPoints: [compaction("c1", "e3")],
      changeMarkers: [modelChange("mc1", "e3"), thinkingChange("tl1", "e3")],
    });
    const markers = dividers.beforeVisible.get(2)?.map((d) => (d.kind === "change" ? d.marker.kind : d.kind));
    expect(markers).toEqual(["compaction", "model", "thinking_level"]);
  });

  it("keeps anchors that sit in the rendered slice and hides ones cropped away", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds: ["e0", "e1"],
      changeMarkers: [modelChange("mc1", "e1"), modelChange("mc2", "e3")],
    });
    expect(dividers.beforeVisible.get(1)?.map((d) => d.kind)).toEqual(["change"]);
    expect(dividers.beforeVisible.size).toBe(1);
  });

  it("keeps unanchored events as trailing dividers", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      compactionPoints: [compaction("c1")],
      changeMarkers: [modelChange("mc1"), thinkingChange("tl1")],
    });
    expect(dividers.trailingCompactionPoints.map((p) => p.entryId)).toEqual(["c1"]);
    expect(dividers.trailingChangeMarkers.map((m) => m.entryId)).toEqual(["mc1", "tl1"]);
    expect(dividers.beforeVisible.size).toBe(0);
  });

  it.each(["model", "thinking_level"] as const)(
    "keeps a pending %s change before the new turn while messages stream",
    (kind) => {
      const marker = kind === "model" ? modelChange("mc1") : thinkingChange("tl1");
      const entryIds = ["old-user", "old-answer"];
      const history = [user("previous task"), assistant([{ type: "text", text: "previous answer" }])];
      for (const streamedMessages of [
        [user("new task")],
        [user("new task"), assistant([{ type: "text", text: "partial answer" }])],
        [
          user("new task"),
          assistant([toolCall("call-live")]),
          toolResult("call-live"),
          assistant([{ type: "text", text: "more output" }]),
        ],
      ]) {
        const timeline = timelineOf([...history, ...streamedMessages], entryIds);
        const dividers = buildTimelineDividers({ timeline, entryIds, changeMarkers: [marker] });
        expect(dividers.beforeVisible.get(2)).toEqual([{ kind: "change", marker }]);
        expect(dividers.trailingChangeMarkers).toEqual([]);
      }
    },
  );

  it("keeps both pending change kinds before the task after invisible history entries", () => {
    const entryIds = ["old-user", "old-call", "old-result"];
    const messages = [user("previous task"), assistant([toolCall("call-a")]), toolResult("call-a"), user("new task")];
    const markers = [modelChange("mc1"), modelChange("mc2"), thinkingChange("tl1")];
    const dividers = buildTimelineDividers({
      timeline: timelineOf(messages, entryIds),
      entryIds,
      changeMarkers: markers,
    });
    expect(dividers.beforeVisible.get(2)).toEqual([
      { kind: "change", marker: markers[1] },
      { kind: "change", marker: markers[2] },
    ]);
    expect(dividers.beforeEntryId.size).toBe(0);
    expect(dividers.trailingChangeMarkers).toEqual([]);
  });

  it("suppresses initial changes before the first pending user message", () => {
    const dividers = buildTimelineDividers({
      timeline: timelineOf([user("first task")], []),
      entryIds: [],
      changeMarkers: [modelChange("mc1"), thinkingChange("tl1")],
    });
    expect(dividers.beforeVisible.size).toBe(0);
    expect(dividers.trailingChangeMarkers).toEqual([]);
  });

  it("does not treat persisted messages missing from entryIds as pending messages", () => {
    const entryIds = ["e0", "e1", "e2", "e3"];
    const dividers = buildTimelineDividers({
      timeline: timelineOf(messages, entryIds),
      entryIds: entryIds.slice(0, 2),
      changeMarkers: [modelChange("mc1")],
    });
    expect(dividers.beforeVisible.size).toBe(0);
    expect(dividers.trailingChangeMarkers).toEqual([modelChange("mc1")]);
  });

  it("produces no dividers when no events are supplied", () => {
    const dividers = buildTimelineDividers({ timeline, entryIds });
    expect(dividers.beforeVisible.size).toBe(0);
    expect(dividers.trailingCompactionPoints).toEqual([]);
    expect(dividers.trailingChangeMarkers).toEqual([]);
  });
});

describe("buildTimelineDividers entry anchoring", () => {
  const messages: AgentMessage[] = [
    user("one"),
    assistant([toolCall("call-a")]),
    toolResult("call-a"),
    assistant([{ type: "text", text: "done" }]),
  ];
  const entryIds = ["e0", "e1", "e2", "e3"];
  const timeline = timelineOf(messages, entryIds);
  const compaction = (entryId: string, beforeMessageEntryId?: string): CompactionPoint => ({
    entryId,
    tokensBefore: 1000,
    summary: "summary",
    beforeMessageEntryId,
    timestamp: "2026-01-02T03:00:00.000Z",
  });
  const modelChange = (entryId: string, beforeMessageEntryId?: string): ChangeMarker => ({
    entryId,
    kind: "model",
    provider: "anthropic",
    modelId: "claude-x",
    beforeMessageEntryId,
    timestamp: "2026-01-02T03:00:01.000Z",
  });

  it("anchors a divider to the visible entry id after an invisible tool result", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      changeMarkers: [modelChange("mc1", "e2")],
    });
    expect(dividers.beforeVisible.get(2)?.map((d) => d.kind)).toEqual(["change"]);
    expect(dividers.beforeEntryId.get("e3")?.map((d) => d.kind)).toEqual(["change"]);
    expect(dividers.beforeEntryId.has("e2")).toBe(false);
  });

  it("keeps beforeEntryId sharing the same divider instances as beforeVisible", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      compactionPoints: [compaction("c1", "e1")],
      changeMarkers: [modelChange("mc1", "e1")],
    });
    expect(dividers.beforeEntryId.get("e1")).toBe(dividers.beforeVisible.get(1));
    expect(dividers.beforeEntryId.get("e1")?.map((d) => d.kind)).toEqual(["compaction", "change"]);
  });

  it("anchors compaction dividers to the visible entry id", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      compactionPoints: [compaction("c1", "e3")],
    });
    expect(dividers.beforeEntryId.get("e3")?.map((d) => d.kind)).toEqual(["compaction"]);
    expect(dividers.beforeVisible.get(2)?.map((d) => d.kind)).toEqual(["compaction"]);
  });

  it("leaves cropped anchors out of both maps", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds: ["e0", "e1"],
      changeMarkers: [modelChange("mc1", "e1"), modelChange("mc2", "e3")],
    });
    expect([...dividers.beforeEntryId.keys()]).toEqual(["e1"]);
    expect([...dividers.beforeVisible.keys()]).toEqual([1]);
  });
});

describe("buildTimelineDividers change marker suppression and folding", () => {
  const entryIds = ["e0", "e1", "e2"];
  const messages: AgentMessage[] = [user("one"), assistant([{ type: "text", text: "hi" }]), user("two")];
  const timeline = timelineOf(messages, entryIds);
  const compaction = (entryId: string, beforeMessageEntryId?: string): CompactionPoint => ({
    entryId,
    tokensBefore: 1000,
    summary: "summary",
    beforeMessageEntryId,
    timestamp: "2026-01-02T03:00:00.000Z",
  });
  const modelChange = (entryId: string, beforeMessageEntryId?: string): ChangeMarker => ({
    entryId,
    kind: "model",
    provider: "anthropic",
    modelId: "claude-x",
    beforeMessageEntryId,
    timestamp: "2026-01-02T03:00:01.000Z",
  });
  const thinkingChange = (entryId: string, beforeMessageEntryId?: string): ChangeMarker => ({
    entryId,
    kind: "thinking_level",
    thinkingLevel: "high",
    beforeMessageEntryId,
    timestamp: "2026-01-02T03:00:02.000Z",
  });

  it("hides change markers landing before or at the first visible user message", () => {
    const leadingAssistantTimeline = timelineOf(
      [assistant([{ type: "text", text: "warmup" }]), user("one"), assistant([{ type: "text", text: "hi" }])],
      entryIds,
    );
    const dividers = buildTimelineDividers({
      timeline: leadingAssistantTimeline,
      entryIds,
      changeMarkers: [modelChange("mc0", "e0"), thinkingChange("tl1", "e1"), modelChange("mc2", "e2")],
    });
    expect(dividers.beforeVisible.size).toBe(1);
    expect(dividers.beforeVisible.get(2)?.map((d) => d.kind)).toEqual(["change"]);
    expect(dividers.trailingChangeMarkers).toEqual([]);
  });

  it("hides every change marker when there is no visible user message", () => {
    const noUserTimeline = timelineOf([assistant([{ type: "text", text: "hi" }])], ["e0"]);
    const dividers = buildTimelineDividers({
      timeline: noUserTimeline,
      entryIds: ["e0"],
      changeMarkers: [modelChange("mc0", "e0"), thinkingChange("tl1")],
    });
    expect(dividers.beforeVisible.size).toBe(0);
    expect(dividers.beforeEntryId.size).toBe(0);
    expect(dividers.trailingChangeMarkers).toEqual([]);
  });

  it("folds consecutive same-kind changes at one anchor to the last one", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      changeMarkers: [
        modelChange("mc1", "e1"),
        modelChange("mc2", "e1"),
        thinkingChange("tl1", "e1"),
        thinkingChange("tl2", "e1"),
      ],
    });
    const markers = dividers.beforeVisible.get(1) ?? [];
    expect(markers.map((d) => (d.kind === "change" ? d.marker.entryId : d.kind))).toEqual(["mc2", "tl2"]);
  });

  it("keeps same-kind changes that land on different anchors", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      changeMarkers: [modelChange("mc1", "e1"), modelChange("mc2", "e2")],
    });
    expect((dividers.beforeVisible.get(1) ?? []).map((d) => (d.kind === "change" ? d.marker.entryId : d.kind))).toEqual(
      ["mc1"],
    );
    expect((dividers.beforeVisible.get(2) ?? []).map((d) => (d.kind === "change" ? d.marker.entryId : d.kind))).toEqual(
      ["mc2"],
    );
  });

  it("folds unanchored same-kind changes to the last one", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      changeMarkers: [modelChange("mc1"), modelChange("mc2"), thinkingChange("tl1")],
    });
    expect(dividers.trailingChangeMarkers.map((m) => m.entryId)).toEqual(["mc2", "tl1"]);
  });

  it("keeps compaction before the folded change at the same landing point", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      compactionPoints: [compaction("c1", "e2")],
      changeMarkers: [modelChange("mc1", "e2"), modelChange("mc2", "e2")],
    });
    const markers = dividers.beforeVisible.get(2) ?? [];
    expect(markers.map((d) => (d.kind === "change" ? d.marker.entryId : d.kind))).toEqual(["compaction", "mc2"]);
  });
});

describe("buildTimelineDividers system prompt changes", () => {
  const messages: AgentMessage[] = [user("one"), assistant([toolCall("call-a")]), toolResult("call-a"), user("two")];
  const entryIds = ["e0", "e1", "e2", "e3"];
  const timeline = timelineOf(messages, entryIds);
  const initialData: SystemPromptChangeEntryData = {
    version: 1,
    initial: true,
    channel: "default",
    segments: [
      { id: "role", labelKey: "Role", mono: false, status: "added" },
      { id: "guidelines", labelKey: "Guidelines", mono: false, status: "added" },
      { id: "agents:/repo/AGENTS.md", labelKey: "/repo/AGENTS.md", mono: true, status: "added" },
    ],
  };
  const diffData: SystemPromptChangeEntryData = {
    version: 1,
    initial: false,
    channel: "default",
    segments: [
      { id: "guidelines", labelKey: "Guidelines", mono: false, status: "updated" },
      { id: "memory", labelKey: "Memory", mono: false, status: "added" },
      { id: "skills", labelKey: "Skills", mono: false, status: "removed" },
    ],
  };
  const overrideData: SystemPromptChangeEntryData = {
    version: 1,
    initial: true,
    channel: "override",
    segments: [
      { id: "override", labelKey: "Override content", mono: false, status: "added" },
      { id: "guidelines", labelKey: "Guidelines", mono: false, status: "added" },
    ],
  };
  const change = (
    entryId: string,
    data: SystemPromptChangeEntryData,
    beforeMessageEntryId?: string,
  ): SystemPromptChange => ({
    entryId,
    data,
    beforeMessageEntryId,
  });

  it("places the initial divider before its anchored visible message with every segment name", () => {
    const divider = change("spc1", initialData, "e3");
    const dividers = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: [divider] });
    expect(dividers.beforeVisible.get(2)).toEqual([{ kind: "system_prompt", change: divider }]);
    const placed = dividers.beforeVisible.get(2)?.[0];
    expect(placed?.kind === "system_prompt" ? placed.change.data.segments.map((segment) => segment.id) : []).toEqual([
      "role",
      "guidelines",
      "agents:/repo/AGENTS.md",
    ]);
  });

  it("keeps the diff segments and their statuses for a mid-session change", () => {
    const divider = change("spc2", diffData, "e3");
    const dividers = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: [divider] });
    const placed = dividers.beforeVisible.get(2)?.[0];
    expect(placed?.kind === "system_prompt" ? placed.change.data : null).toEqual(diffData);
  });

  it("projects injection segment changes in the same label vocabulary as the panel", () => {
    const injectionData: SystemPromptChangeEntryData = {
      version: 1,
      initial: false,
      channel: "default",
      segments: [
        { id: "reminder", label: "tool:reminder", mono: false, injection: true, status: "added" },
        { id: "hint", labelKey: "ui:hint", mono: false, injection: true, status: "updated" },
        { id: "stale", label: "tool:stale", mono: false, injection: true, status: "removed" },
      ],
    };
    const divider = change("spc-injected", injectionData, "e3");
    const dividers = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: [divider] });

    expect(dividers.beforeVisible.get(2)).toEqual([{ kind: "system_prompt", change: divider }]);
    expect(dividers.beforeVisible.get(2)?.[0]).toMatchObject({
      change: { data: { segments: injectionData.segments } },
    });
  });

  it("keeps the override channel on the divider", () => {
    const divider = change("spc3", overrideData, "e3");
    const dividers = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: [divider] });
    const placed = dividers.beforeVisible.get(2)?.[0];
    expect(placed?.kind === "system_prompt" ? placed.change.data.channel : null).toBe("override");
  });

  it("orders compaction, change, then system prompt at the same visible index", () => {
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      compactionPoints: [{ entryId: "c1", tokensBefore: 1000, summary: "summary", beforeMessageEntryId: "e3" }],
      changeMarkers: [{ entryId: "mc1", kind: "model", provider: "p", modelId: "m", beforeMessageEntryId: "e3" }],
      systemPromptChanges: [change("spc1", initialData, "e3")],
    });
    expect(dividers.beforeVisible.get(2)?.map((d) => d.kind)).toEqual(["compaction", "change", "system_prompt"]);
  });

  it("anchors after an invisible entry to the next visible message", () => {
    const divider = change("spc1", initialData, "e2");
    const dividers = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: [divider] });
    expect(dividers.beforeVisible.get(2)).toEqual([{ kind: "system_prompt", change: divider }]);
    expect(dividers.beforeEntryId.get("e3")).toBe(dividers.beforeVisible.get(2));
  });

  it("keeps unanchored changes as trailing dividers", () => {
    const divider = change("spc1", initialData);
    const dividers = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: [divider] });
    expect(dividers.trailingSystemPromptChanges).toEqual([divider]);
    expect(dividers.beforeVisible.size).toBe(0);
  });

  it("drops changes anchored to entries cropped out of the rendered slice", () => {
    const divider = change("spc1", initialData, "e3");
    const cropped = buildTimelineDividers({ timeline, entryIds: ["e0", "e1"], systemPromptChanges: [divider] });
    expect(cropped.beforeVisible.size).toBe(0);
    expect(cropped.trailingSystemPromptChanges).toEqual([]);
  });

  it("projects the same dividers when replaying persisted entries", () => {
    const persisted = [change("spc1", initialData, "e1"), change("spc2", diffData, "e3")];
    const first = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: persisted });
    const replayed = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: persisted });
    expect(replayed.beforeVisible).toEqual(first.beforeVisible);
    expect(replayed.trailingSystemPromptChanges).toEqual(first.trailingSystemPromptChanges);
    expect(first.beforeVisible.get(1)?.map((d) => d.kind)).toEqual(["system_prompt"]);
    expect(first.beforeVisible.get(2)?.map((d) => d.kind)).toEqual(["system_prompt"]);
  });
});

describe("system prompt record placement", () => {
  const data: SystemPromptChangeEntryData = {
    version: 1,
    initial: false,
    channel: "default",
    segments: [{ id: "guidelines", labelKey: "Guidelines", mono: false, status: "updated" }],
  };
  const change = (entryId: string, beforeMessageEntryId?: string): SystemPromptChange => ({
    entryId,
    data,
    beforeMessageEntryId,
  });

  it("lands an intra-turn record at its process message anchor and hoists it out of the process range", () => {
    const messages: AgentMessage[] = [
      user("one"),
      assistant([toolCall("call-a")]),
      toolResult("call-a"),
      assistant([{ type: "text", text: "done" }]),
    ];
    const entryIds = ["e0", "e1", "e2", "e3"];
    const timeline = timelineOf(messages, entryIds);
    const record = change("spc1", "e1");
    const dividers = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: [record] });
    const records = systemPromptRecordsByVisible(dividers);
    expect(records.get(1)).toEqual([record]);
    expect(systemPromptRecordsInSessionRange(messages, timeline, records, 1, 3)).toEqual([record]);
  });

  it("keeps a cross-turn record before the next turn's user message and out of the process range", () => {
    const messages: AgentMessage[] = [
      user("one"),
      assistant([{ type: "text", text: "answer" }]),
      user("two"),
      assistant([{ type: "text", text: "done" }]),
    ];
    const entryIds = ["e0", "e1", "e2", "e3"];
    const timeline = timelineOf(messages, entryIds);
    const record = change("spc1", "e2");
    const dividers = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: [record] });
    const records = systemPromptRecordsByVisible(dividers);
    expect(records.get(2)).toEqual([record]);
    expect(systemPromptRecordsInSessionRange(messages, timeline, records, 1, 2)).toEqual([]);
  });

  it("keeps structural dividers ahead of records at the same anchor", () => {
    const messages: AgentMessage[] = [user("one"), assistant([{ type: "text", text: "done" }])];
    const entryIds = ["e0", "e1"];
    const timeline = timelineOf(messages, entryIds);
    const record = change("spc1", "e1");
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      compactionPoints: [{ entryId: "c1", tokensBefore: 1000, summary: "summary", beforeMessageEntryId: "e1" }],
      changeMarkers: [{ entryId: "mc1", kind: "model", provider: "p", modelId: "m", beforeMessageEntryId: "e1" }],
      systemPromptChanges: [record],
    });
    const bucket = dividers.beforeVisible.get(1) ?? [];
    expect(bucket.map((d) => d.kind)).toEqual(["compaction", "change", "system_prompt"]);
    const { structural, records } = partitionTimelineDividers(bucket);
    expect(structural.map((d) => d.kind)).toEqual(["compaction", "change"]);
    expect(records).toEqual([record]);
  });

  it("leaves unanchored records out of visible buckets as trailing", () => {
    const messages: AgentMessage[] = [user("one"), assistant([{ type: "text", text: "done" }])];
    const entryIds = ["e0", "e1"];
    const timeline = timelineOf(messages, entryIds);
    const record = change("spc1");
    const dividers = buildTimelineDividers({ timeline, entryIds, systemPromptChanges: [record] });
    const records = systemPromptRecordsByVisible(dividers);
    expect(records.size).toBe(0);
    expect(dividers.trailingSystemPromptChanges).toEqual([record]);
    expect(systemPromptRecordsInSessionRange(messages, timeline, records, 0, 2)).toEqual([]);
  });

  it("partitions an absent bucket into nothing", () => {
    expect(partitionTimelineDividers(undefined)).toEqual({ structural: [], records: [], retries: [] });
  });
});

describe("model retry placement", () => {
  const retry = (entryId: string, beforeMessageEntryId?: string, attempt = 1): ModelRetry => ({
    entryId,
    attempt,
    maxAttempts: 3,
    delayMs: 1000,
    errorMessage: "rate limited",
    beforeMessageEntryId,
  });

  it("anchors a retry before the next visible message", () => {
    const messages: AgentMessage[] = [user("one"), assistant([{ type: "text", text: "done" }])];
    const entryIds = ["e0", "e1"];
    const timeline = timelineOf(messages, entryIds);
    const record = retry("r1", "e1");
    const dividers = buildTimelineDividers({ timeline, entryIds, modelRetries: [record] });
    expect(modelRetryRecordsByVisible(dividers).get(1)).toEqual([record]);
    expect(dividers.trailingModelRetries).toEqual([]);
  });

  it("keeps unanchored retries as trailing", () => {
    const messages: AgentMessage[] = [user("one"), assistant([{ type: "text", text: "done" }])];
    const entryIds = ["e0", "e1"];
    const timeline = timelineOf(messages, entryIds);
    const record = retry("r1");
    const dividers = buildTimelineDividers({ timeline, entryIds, modelRetries: [record] });
    expect(modelRetryRecordsByVisible(dividers).size).toBe(0);
    expect(dividers.trailingModelRetries).toEqual([record]);
  });

  it("orders retries after system prompt records at the same anchor", () => {
    const messages: AgentMessage[] = [user("one"), assistant([{ type: "text", text: "done" }])];
    const entryIds = ["e0", "e1"];
    const timeline = timelineOf(messages, entryIds);
    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      systemPromptChanges: [
        {
          entryId: "spc1",
          data: { version: 1, initial: true, channel: "default", segments: [] },
          beforeMessageEntryId: "e1",
        },
      ],
      modelRetries: [retry("r1", "e1")],
    });
    expect(dividers.beforeVisible.get(1)?.map((d) => d.kind)).toEqual(["system_prompt", "model_retry"]);
  });
});

describe("buildTimelineDividers trailing records with unsaved messages", () => {
  const trailingCompaction: CompactionPoint = {
    entryId: "c1",
    tokensBefore: 1000,
    summary: "summary",
    timestamp: "2026-01-02T03:00:00.000Z",
  };
  const trailingPrompt: SystemPromptChange = {
    entryId: "spc1",
    data: { version: 1, initial: true, channel: "default", segments: [] },
  };
  const trailingRetry: ModelRetry = {
    entryId: "r1",
    attempt: 1,
    maxAttempts: 3,
    delayMs: 1000,
    errorMessage: "rate limited",
  };

  it("anchors trailing records before a message the client has not persisted yet", () => {
    const messages: AgentMessage[] = [user("one"), user("two")];
    const entryIds = ["e0"];
    const timeline = timelineOf(messages, entryIds);

    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      compactionPoints: [trailingCompaction],
      systemPromptChanges: [trailingPrompt],
      modelRetries: [trailingRetry],
    });

    expect(dividers.beforeVisible.get(1)?.map((d) => d.kind)).toEqual(["compaction", "system_prompt", "model_retry"]);
    expect(dividers.trailingCompactionPoints).toEqual([]);
    expect(dividers.trailingSystemPromptChanges).toEqual([]);
    expect(dividers.trailingModelRetries).toEqual([]);
  });

  it("keeps trailing records trailing when every rendered message is persisted", () => {
    const messages: AgentMessage[] = [user("one")];
    const entryIds = ["e0"];
    const timeline = timelineOf(messages, entryIds);

    const dividers = buildTimelineDividers({
      timeline,
      entryIds,
      compactionPoints: [trailingCompaction],
      systemPromptChanges: [trailingPrompt],
      modelRetries: [trailingRetry],
    });

    expect(dividers.beforeVisible.size).toBe(0);
    expect(dividers.trailingCompactionPoints).toEqual([trailingCompaction]);
    expect(dividers.trailingSystemPromptChanges).toEqual([trailingPrompt]);
    expect(dividers.trailingModelRetries).toEqual([trailingRetry]);
  });
});
