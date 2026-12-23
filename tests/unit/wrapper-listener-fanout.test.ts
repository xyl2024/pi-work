import { describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { watchSettled } from "@/lib/server/turn/orchestrate";
import type { SessionEvent } from "@/lib/shared/session-events";
import { createFakeAgentSession } from "./support/fake-agent-session";

describe("wrapper event fan-out", () => {
  it("still delivers agent_settled to a later listener when an earlier one unsubscribes inside its callback", async () => {
    const fake = createFakeAgentSession({ sessionId: "child-1" });
    const wrapper = new AgentSessionWrapper(fake.inner, "subagent", null);
    wrapper.start();
    const watched = watchSettled(wrapper);
    const seen: string[] = [];
    wrapper.onEvent((event: SessionEvent) => seen.push(event.type));

    fake.push({ type: "agent_start" });
    fake.push({ type: "agent_end", messages: [], willRetry: false });
    fake.push({ type: "agent_settled" });
    await watched;

    expect(seen).toEqual(["agent_start", "agent_end", "agent_settled"]);
    wrapper.destroy();
  });
});
