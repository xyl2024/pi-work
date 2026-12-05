import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BlockView } from "@/components/chat/message-view/blocks";
import { I18nProvider } from "@/hooks/useI18n";
import {
  AskUserQuestionsRuntimeProvider,
  type AskUserQuestionsRuntime,
} from "@/components/chat/ask-user-questions-panel/runtime";
import { readPostedQuestions } from "@/lib/shared/ask-user-questions-session";
import type { AskUserQuestion } from "@/lib/shared/ask-user-questions-tool-types";
import type { ToolCallContent, ToolResultMessage } from "@/lib/shared/types";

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

const askCall = {
  type: "toolCall",
  toolCallId: "call-1",
  toolName: "ask_user_questions",
  input: { questions },
} as unknown as ToolCallContent;

function toolResult(details: unknown): ToolResultMessage {
  return {
    role: "toolResult",
    toolCallId: "call-1",
    toolName: "ask_user_questions",
    content: [{ type: "text", text: "posted" }],
    details,
  } as ToolResultMessage;
}

function runtime(overrides: Partial<AskUserQuestionsRuntime> = {}): AskUserQuestionsRuntime {
  return {
    sessionId: "s1",
    cardsEnabled: true,
    agentRunning: false,
    cards: new Map(),
    optimisticAnswers: new Map(),
    submit: async () => {},
    ...overrides,
  };
}

function render(result: ToolResultMessage | undefined, cardsEnabled: boolean): string {
  return renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(
        AskUserQuestionsRuntimeProvider,
        { value: runtime({ cardsEnabled }) },
        createElement(BlockView, {
          block: askCall,
          toolResults: result ? new Map([[result.toolCallId, result]]) : undefined,
        }),
      ),
    ),
  );
}

describe("readPostedQuestions", () => {
  it("reads the questions a posted batch carries", () => {
    expect(readPostedQuestions({ questions, pending: true })).toEqual(questions);
  });

  it("ignores an error result that carries no card content", () => {
    expect(readPostedQuestions({ questions: [], pending: false, error: "unavailable" })).toBeNull();
  });

  it("ignores a result that never posted a batch", () => {
    expect(readPostedQuestions(undefined)).toBeNull();
    expect(readPostedQuestions({ questions })).toBeNull();
  });

  it("ignores a malformed question list", () => {
    expect(readPostedQuestions({ questions: [{ header: "Location" }], pending: true })).toBeNull();
  });
});

describe("the ask_user_questions block", () => {
  it("turns into the question card once the batch is posted", () => {
    const html = render(toolResult({ questions, pending: true }), true);

    expect(html).toContain("Where should the new file go?");
    expect(html).toContain("src");
  });

  it("stays a plain tool row while the call has no posted batch", () => {
    const html = render(undefined, true);

    expect(html).not.toContain("Where should the new file go?");
    expect(html).toContain("Ask user questions");
  });

  it("renders an error result as a plain tool row, not an empty card", () => {
    const html = render(toolResult({ questions: [], pending: false, error: "unavailable" }), true);

    expect(html).not.toContain("Where should the new file go?");
    expect(html).toContain("Ask user questions");
  });

  it("shows no card where question cards are switched off", () => {
    const html = render(toolResult({ questions, pending: true }), false);

    expect(html).not.toContain("Where should the new file go?");
    expect(html).toContain("Ask user questions");
  });
});
