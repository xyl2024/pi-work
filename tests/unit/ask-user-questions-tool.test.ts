import { describe, expect, it } from "vitest";
import { buildAskUserQuestionsTool } from "@/lib/server/ask-user-questions-tool";
import type { AskUserQuestion } from "@/lib/shared/ask-user-questions-tool-types";

const questions: AskUserQuestion[] = [
  {
    question: "Where should the new file go?",
    header: "Location",
    multiSelect: false,
    required: true,
    options: [
      { label: "src", description: "Next to the source.", recommended: { reason: "Keeps it discoverable." } },
      { label: "tests", description: "In the test tree." },
    ],
  },
];

const params = { questions };

const ctx = {} as Parameters<NonNullable<ReturnType<typeof buildAskUserQuestionsTool>[number]["execute"]>>[4];

const execute = (
  tool: ReturnType<typeof buildAskUserQuestionsTool>[number],
  toolCallId = "call-1",
) => tool.execute!(toolCallId, params, undefined, undefined, ctx);

const textOf = (result: { content: unknown }): string =>
  (result.content as Array<{ type: string; text?: string }>)
    .map((part) => part.text ?? "")
    .join("");

describe("ask_user_questions posting questions", () => {
  it("resolves right away and marks the batch as finished", async () => {
    const posted: Array<{ toolCallId: string; headers: string[] }> = [];
    const [tool] = buildAskUserQuestionsTool({
      source: "user",
      postQuestions: (toolCallId, postedQuestions) => {
        posted.push({ toolCallId, headers: postedQuestions.map((q) => q.header) });
      },
    });

    const result = await execute(tool);

    expect(result.terminate).toBe(true);
    expect(posted).toEqual([{ toolCallId: "call-1", headers: ["Location"] }]);
  });

  it("tells the model the questions are posted, the turn ends, and answers arrive as the next user message", async () => {
    const [tool] = buildAskUserQuestionsTool({ source: "user", postQuestions: () => {} });

    const text = textOf(await execute(tool));

    expect(text).toContain("card");
    expect(text).toMatch(/turn (is )?(now )?(over|ended|ends)/i);
    expect(text).toMatch(/next user message/i);
    expect(text).toMatch(/on its own|alone|by itself/i);
    expect(text).not.toContain("Error:");
  });

  it("carries the questions and a pending marker in its details, never answers", async () => {
    const [tool] = buildAskUserQuestionsTool({ source: "user", postQuestions: () => {} });

    const result = await execute(tool);

    expect(result.details).toEqual({ questions, pending: true });
    expect(JSON.stringify(result.details)).not.toContain("selectedLabels");
  });
});

describe("ask_user_questions without a user", () => {
  it("refuses in a scheduled task without posting anything", async () => {
    let posted = 0;
    const [tool] = buildAskUserQuestionsTool({
      source: "scheduled",
      postQuestions: () => {
        posted += 1;
      },
    });

    const result = await execute(tool);

    expect(posted).toBe(0);
    expect(result.terminate).toBeUndefined();
    expect(textOf(result)).toContain("unavailable in scheduled tasks");
  });

  it("refuses in a subagent session without posting anything", async () => {
    let posted = 0;
    const [tool] = buildAskUserQuestionsTool({
      source: "subagent",
      postQuestions: () => {
        posted += 1;
      },
    });

    const result = await execute(tool);

    expect(posted).toBe(0);
    expect(result.terminate).toBeUndefined();
    expect(textOf(result)).toContain("unavailable in a subagent session");
  });

  it("errors when no UI bridge is wired, without marking a batch as pending", async () => {
    const [tool] = buildAskUserQuestionsTool({ source: "user" });

    const result = await execute(tool);

    expect(textOf(result)).toContain("no UI bridge");
    expect(result.terminate).toBeUndefined();
    expect(result.details).toEqual({ questions: [], pending: false, error: expect.any(String) });
  });

  it("keeps answering on h5", async () => {
    let posted = 0;
    const [tool] = buildAskUserQuestionsTool({
      source: "h5",
      postQuestions: () => {
        posted += 1;
      },
    });

    expect((await execute(tool)).terminate).toBe(true);
    expect(posted).toBe(1);
  });
});
