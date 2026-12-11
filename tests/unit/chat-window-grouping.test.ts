import { describe, expect, it } from "vitest";
import { carriesPiWorkUiCard } from "@/components/chat/chat-window/utils";
import type { AgentMessage } from "@/lib/shared/types";

function assistant(blocks: AgentMessage["content"]): AgentMessage {
  return { role: "assistant", content: blocks, model: "m", provider: "p", usage: null } as unknown as AgentMessage;
}

describe("carriesPiWorkUiCard", () => {
  it("recognizes the render action of the ui tool", () => {
    expect(
      carriesPiWorkUiCard(
        assistant([
          {
            type: "toolCall",
            toolCallId: "1",
            toolName: "pi_work_ui",
            input: { action: "render", ui: "root = Stack([])" },
          },
        ]),
      ),
    ).toBe(true);
  });

  it("leaves the catalog actions inside the folded process list", () => {
    expect(
      carriesPiWorkUiCard(
        assistant([{ type: "toolCall", toolCallId: "1", toolName: "pi_work_ui", input: { action: "list" } }]),
      ),
    ).toBe(false);
  });

  it("ignores other tools that happen to take a render action", () => {
    expect(
      carriesPiWorkUiCard(
        assistant([{ type: "toolCall", toolCallId: "1", toolName: "bash", input: { action: "render" } }]),
      ),
    ).toBe(false);
  });

  it("ignores messages without tool calls", () => {
    expect(carriesPiWorkUiCard(assistant([{ type: "text", text: "hi" }]))).toBe(false);
    expect(carriesPiWorkUiCard({ role: "user", content: "hi" } as unknown as AgentMessage)).toBe(false);
  });
});
