import { afterEach, describe, expect, it } from "vitest";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import {
  ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE,
  ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE,
  type AskUserQuestionsAnswerEntryData,
  type AskUserQuestionsRequestEntryData,
} from "@/lib/shared/ask-user-questions-session";
import { MESSAGE_ORIGIN_ENTRY_TYPE, type MessageOriginEntryData } from "@/lib/shared/message-origin";
import type { AskUserQuestion } from "@/lib/shared/ask-user-questions-tool-types";
import type { SessionEvent } from "@/lib/shared/session-events";
import { createFakeAgentSession, type FakeAgentSession } from "./support/fake-agent-session";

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

function startWrapper(options: { rejectPrompts?: string } = {}): {
  fake: FakeAgentSession;
  wrapper: AgentSessionWrapper;
  events: SessionEvent[];
} {
  const fake = createFakeAgentSession(options);
  const wrapper = new AgentSessionWrapper(fake.inner, "user", null);
  const events: SessionEvent[] = [];
  wrapper.onEvent((event) => events.push(event));
  wrapper.start();
  return { fake, wrapper, events };
}

const answer = { questionIndex: 0, selectedLabels: ["src"], otherText: null };

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("asking a question posts it to the conversation", () => {
  it("records the request entry and broadcasts the request event", () => {
    const { fake, wrapper, events } = startWrapper();

    wrapper.postQuestions("call-1", questions);

    const entries = fake.customEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0].customType).toBe(ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE);
    expect(entries[0].data).toEqual({
      toolCallId: "call-1",
      questions,
      timestamp: expect.any(Number),
    } satisfies AskUserQuestionsRequestEntryData);
    expect(events).toContainEqual({
      type: "ask_user_questions_request",
      toolCallId: "call-1",
      questions,
      ts: expect.any(Number),
    });
  });
});

describe("ask_user_questions_answer", () => {
  it("broadcasts the settlement so other clients drop the pending dot", async () => {
    const { wrapper, events } = startWrapper();
    wrapper.postQuestions("call-1", questions);

    await wrapper.send({
      type: "ask_user_questions_answer",
      toolCallId: "call-1",
      answers: [answer],
    });

    expect(events).toContainEqual({
      type: "ask_user_questions_answer",
      toolCallId: "call-1",
      answers: [answer],
    });
  });

  it("records the answer and sends it as an ordinary user message", async () => {
    const { fake, wrapper } = startWrapper();
    wrapper.postQuestions("call-1", questions);

    const result = await wrapper.send({
      type: "ask_user_questions_answer",
      toolCallId: "call-1",
      answers: [answer],
    });

    expect(result).toEqual({ ok: true });
    const answers = fake.customEntries().filter((e) => e.customType === ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE);
    expect(answers).toHaveLength(1);
    expect(answers[0].data).toEqual({
      toolCallId: "call-1",
      answers: [answer],
      timestamp: expect.any(Number),
    } satisfies AskUserQuestionsAnswerEntryData);
    const [message] = fake.prompts();
    expect(message).toContain("Where should the new file go?");
    expect(message).toContain("→ src");
  });

  it("settles the batch only after the answer message went out", async () => {
    const { fake, wrapper } = startWrapper();
    wrapper.postQuestions("call-1", questions);

    await wrapper.send({
      type: "ask_user_questions_answer",
      toolCallId: "call-1",
      answers: [answer],
    });

    const actions = fake.actions();
    expect(actions.indexOf(`prompt:${fake.prompts()[0]}`)).toBeLessThan(
      actions.indexOf(`custom_entry:${ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE}`),
    );
  });

  it("keeps the batch pending when the answer message cannot be sent", async () => {
    const { fake, wrapper, events } = startWrapper({ rejectPrompts: "model unavailable" });
    wrapper.postQuestions("call-1", questions);

    await expect(
      wrapper.send({ type: "ask_user_questions_answer", toolCallId: "call-1", answers: [answer] }),
    ).rejects.toThrow(/could not be sent|could not be posted/i);
    expect(fake.customEntries().filter((e) => e.customType === ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE)).toHaveLength(0);
    expect(events.some((event) => event.type === "ask_user_questions_answer")).toBe(false);

    fake.failPrompts(undefined);
    await expect(
      wrapper.send({ type: "ask_user_questions_answer", toolCallId: "call-1", answers: [answer] }),
    ).resolves.toEqual({ ok: true });
  });

  it("marks the message with a question-answer origin", async () => {
    const { fake, wrapper, events } = startWrapper();
    wrapper.postQuestions("call-1", questions);
    await wrapper.send({
      type: "ask_user_questions_answer",
      toolCallId: "call-1",
      answers: [answer],
    });

    const [message] = fake.prompts();
    fake.push({
      type: "message_end",
      message: { role: "user", content: [{ type: "text", text: message }] },
    } as unknown as SessionEvent);
    await flush();

    const userEvent = events.find(
      (event) => event.type === "message_end" && (event.message as { role?: string } | undefined)?.role === "user",
    ) as { origin?: unknown } | undefined;
    expect(userEvent?.origin).toEqual({ kind: "question-answer", toolCallId: "call-1" });
    const origins = fake.customEntries().filter((e) => e.customType === MESSAGE_ORIGIN_ENTRY_TYPE);
    expect(origins).toHaveLength(1);
    expect((origins[0].data as MessageOriginEntryData).origin).toEqual({
      kind: "question-answer",
      toolCallId: "call-1",
    });
  });

  it("rejects an answer for a question that was never asked", async () => {
    const { fake, wrapper } = startWrapper();

    await expect(
      wrapper.send({ type: "ask_user_questions_answer", toolCallId: "nope", answers: [answer] }),
    ).rejects.toThrow(/never asked|unknown/i);
    expect(fake.prompts()).toHaveLength(0);
  });

  it("rejects a second answer for the same question", async () => {
    const { fake, wrapper } = startWrapper();
    wrapper.postQuestions("call-1", questions);
    await wrapper.send({ type: "ask_user_questions_answer", toolCallId: "call-1", answers: [answer] });

    await expect(
      wrapper.send({ type: "ask_user_questions_answer", toolCallId: "call-1", answers: [answer] }),
    ).rejects.toThrow(/already/i);
    expect(fake.prompts()).toHaveLength(1);
  });

  it("drops labels the question does not offer", async () => {
    const { fake, wrapper } = startWrapper();
    wrapper.postQuestions("call-1", questions);

    await wrapper.send({
      type: "ask_user_questions_answer",
      toolCallId: "call-1",
      answers: [{ questionIndex: 0, selectedLabels: ["src", "bogus"], otherText: "x" }],
    });

    expect(fake.prompts()[0]).toContain("→ src");
    expect(fake.prompts()[0]).not.toContain("bogus");
  });
});

describe("ask_user_questions_decision", () => {
  it("is gone", async () => {
    const { wrapper } = startWrapper();
    await expect(
      wrapper.send({ type: "ask_user_questions_decision", toolCallId: "call-1", decision: { answers: [] } }),
    ).rejects.toThrow(/Unsupported command/);
  });
});

afterEach(() => {
  delete (globalThis as { __piSessionIdleDestroyOwner?: unknown }).__piSessionIdleDestroyOwner;
});
