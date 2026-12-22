import { describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { buildSystemPromptChangeEntryData } from "@/lib/shared/system-prompt-change";
import type { SessionEvent } from "@/lib/shared/session-events";
import { createFakeAgentSession } from "./support/fake-agent-session";

describe("live system prompt batches", () => {
  it("emits one event per segment and keeps them for stream replay", () => {
    const fake = createFakeAgentSession({ sessionId: "batch-session" });
    const wrapper = new AgentSessionWrapper(fake.inner, "user", null);
    const received: SessionEvent[] = [];
    const unsubscribe = wrapper.onEvent((event) => received.push(event));
    const data = buildSystemPromptChangeEntryData(
      "default",
      true,
      [
        { id: "role", labelKey: "Role", mono: false, status: "added" },
        { id: "memory", labelKey: "Memory", mono: false, status: "added" },
      ],
      "FULL PROMPT",
      { role: "ROLE TEXT", memory: "MEMORY TEXT" },
    );

    wrapper.publishSystemPromptChange("entry-1", data);

    expect(received).toEqual([
      {
        type: "system_prompt_batch",
        batch: {
          id: "entry-1:role",
          entryId: "entry-1",
          channel: "default",
          initial: true,
          segment: { id: "role", labelKey: "Role", mono: false, status: "added" },
          text: "ROLE TEXT",
        },
      },
      {
        type: "system_prompt_batch",
        batch: {
          id: "entry-1:memory",
          entryId: "entry-1",
          channel: "default",
          initial: true,
          segment: { id: "memory", labelKey: "Memory", mono: false, status: "added" },
          text: "MEMORY TEXT",
        },
      },
    ]);
    expect(wrapper.snapshotLiveSystemPromptBatches()).toEqual(received);

    unsubscribe();
    wrapper.publishSystemPromptChange("entry-2", {
      version: 1,
      initial: false,
      channel: "default",
      segments: [{ id: "guidelines", labelKey: "Guidelines", mono: false, status: "updated" }],
      systemPrompt: "FULL PROMPT",
      batchTexts: { guidelines: "UPDATED GUIDELINES" },
    });
    expect(received).toHaveLength(2);
    expect(wrapper.snapshotLiveSystemPromptBatches()).toHaveLength(3);
    wrapper.destroy();
    expect(wrapper.snapshotLiveSystemPromptBatches()).toEqual([]);
  });
});
