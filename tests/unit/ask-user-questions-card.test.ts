// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AskUserQuestionsCard } from "@/components/chat/ask-user-questions-panel/AskUserQuestionsCard";
import { BlockView } from "@/components/chat/message-view/blocks";
import { I18nProvider } from "@/hooks/useI18n";
import {
  AskUserQuestionsRuntimeProvider,
  type AskUserQuestionsRuntime,
} from "@/components/chat/ask-user-questions-panel/runtime";
import { readPostedQuestions, type AskUserQuestionsCardState } from "@/lib/shared/ask-user-questions-session";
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

function answeredCards(
  asked: AskUserQuestion[],
  selectedLabels: string[],
): ReadonlyMap<string, AskUserQuestionsCardState> {
  return new Map([
    [
      "call-1",
      {
        toolCallId: "call-1",
        questions: asked,
        timestamp: 1,
        answer: [{ questionIndex: 0, selectedLabels, otherText: null }],
      },
    ],
  ]);
}

function renderAnswered(asked: AskUserQuestion[], selectedLabels: string[]): string {
  return renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(
        AskUserQuestionsRuntimeProvider,
        { value: runtime({ cards: answeredCards(asked, selectedLabels) }) },
        createElement(BlockView, {
          block: askCall,
          toolResults: new Map([["call-1", toolResult({ questions: asked, pending: true })]]),
        }),
      ),
    ),
  );
}

const optionalQuestions: AskUserQuestion[] = [
  {
    question: "Anything extra to note?",
    header: "Notes",
    multiSelect: false,
    required: false,
    options: [
      { label: "src", description: "Next to the source." },
      { label: "tests", description: "In the test tree." },
    ],
  },
];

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

  it("keeps the question form on an answered card instead of an answer summary", () => {
    const html = renderAnswered(questions, ["src"]);

    expect(html).toContain("Where should the new file go?");
    expect(html).toContain("Next to the source.");
    expect(html).toContain("In the test tree.");
    expect(html).toContain("Other");
    expect(html).not.toContain("未作答");
  });

  it("marks the answer already given on that question form", () => {
    const html = renderAnswered(questions, ["src"]);
    const chosen = html.match(/<input[^>]*id="ask-opt-Location-0"[^>]*>/)?.[0] ?? "";
    const notChosen = html.match(/<input[^>]*id="ask-opt-Location-1"[^>]*>/)?.[0] ?? "";

    expect(chosen).toContain("checked");
    expect(notChosen).not.toContain("checked");
  });

  it("disables Submit once the batch is answered", () => {
    const open = render(toolResult({ questions: optionalQuestions, pending: true }), true);
    const answered = renderAnswered(optionalQuestions, ["src"]);
    const submit = (html: string) => html.match(/<button[^>]*>Submit<\/button>/)?.[0] ?? "";

    expect(submit(open)).not.toBe("");
    expect(submit(open)).not.toContain("disabled");
    expect(submit(answered)).toContain("disabled");
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollTo = () => {};

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

function mountCard(asked: AskUserQuestion[], submit: (id: string, answers: unknown) => Promise<void>) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(
          AskUserQuestionsRuntimeProvider,
          { value: runtime({ submit: submit as never }) },
          createElement(AskUserQuestionsCard, { toolCallId: "call-1", questions: asked }),
        ),
      ),
    );
  });
  return host;
}

const twoRequiredQuestions: AskUserQuestion[] = [
  { ...optionalQuestions[0], required: true },
  {
    question: "Which branch?",
    header: "Branch",
    multiSelect: false,
    required: true,
    options: [
      { label: "main", description: "The default branch." },
      { label: "next", description: "The integration branch." },
    ],
  },
];

describe("sending the answer", () => {
  it("waits for the Submit button on an optional single-select question", () => {
    vi.useFakeTimers();
    const submit = vi.fn(async () => {});
    const host = mountCard(optionalQuestions, submit);

    act(() => {
      host.querySelector<HTMLInputElement>("#ask-opt-Notes-0")!.click();
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(submit).not.toHaveBeenCalled();

    act(() => {
      [...host.querySelectorAll("button")].find((b) => b.textContent === "Submit")!.click();
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("still moves to the next question on its own", () => {
    vi.useFakeTimers();
    const submit = vi.fn(async () => {});
    const host = mountCard(twoRequiredQuestions, submit);

    act(() => {
      host.querySelector<HTMLInputElement>("#ask-opt-Notes-0")!.click();
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    const tabs = [...host.querySelectorAll<HTMLButtonElement>("[role=tab]")];

    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector("#ask-opt-Branch-0")).not.toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });

  it("waits for the Submit button after every question is answered and a pick changes", () => {
    vi.useFakeTimers();
    const submit = vi.fn(async () => {});
    const host = mountCard(twoRequiredQuestions, submit);

    act(() => {
      host.querySelector<HTMLInputElement>("#ask-opt-Notes-0")!.click();
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      host.querySelector<HTMLInputElement>("#ask-opt-Branch-0")!.click();
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      host.querySelector<HTMLInputElement>("#ask-opt-Branch-1")!.click();
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(submit).not.toHaveBeenCalled();

    act(() => {
      [...host.querySelectorAll("button")].find((b) => b.textContent === "Submit")!.click();
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
