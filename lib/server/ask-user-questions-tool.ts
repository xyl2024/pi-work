import { Type, type Static } from "typebox";
import { defineTool } from "@earendil-works/pi-coding-agent";
import {
  ASK_USER_QUESTIONS_TOOL_NAME,
  ASK_USER_QUESTIONS_MAX_QUESTIONS,
  ASK_USER_QUESTIONS_MIN_QUESTIONS,
  ASK_USER_QUESTIONS_MAX_OPTIONS,
  ASK_USER_QUESTIONS_MIN_OPTIONS,
  ASK_USER_QUESTIONS_HEADER_MAX,
  ASK_USER_QUESTIONS_QUESTION_MAX,
  ASK_USER_QUESTIONS_DESCRIPTION_MAX,
  ASK_USER_QUESTIONS_OTHER_LABEL,
  validateAskUserQuestions,
  type AskUserQuestion,
  type AskUserQuestionsDetails,
} from "../shared/ask-user-questions-tool-types";
import { createLogger } from "./logger";

export { ASK_USER_QUESTIONS_TOOL_NAME };
export type {
  AskUserQuestion,
  AskUserQuestionsDetails,
} from "../shared/ask-user-questions-tool-types";
export {
  ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
} from "../shared/ask-user-questions-tool-types";

const log = createLogger("ask-user-questions-tool");

const AskUserQuestionsParamsSchema = Type.Object({
  questions: Type.Array(
    Type.Object({
      question: Type.String({
        description: `Long-form question text shown to the user. Max ${ASK_USER_QUESTIONS_QUESTION_MAX} chars.`,
        maxLength: ASK_USER_QUESTIONS_QUESTION_MAX,
        minLength: 1,
      }),
      header: Type.String({
        description: `Short chip label (1-${ASK_USER_QUESTIONS_HEADER_MAX} chars). Used to reference this question in the agent-visible answer summary.`,
        maxLength: ASK_USER_QUESTIONS_HEADER_MAX,
        minLength: 1,
      }),
      multiSelect: Type.Boolean({
        description: "Allow multiple selections. Default false.",
        default: false,
      }),
      required: Type.Optional(
        Type.Boolean({
          description: "User must answer this question to submit. Default true when omitted.",
        }),
      ),
      options: Type.Array(
        Type.Object({
          label: Type.String({
            description: `1-5 word label. Exact match "${ASK_USER_QUESTIONS_OTHER_LABEL}" enables free-text input mode.`,
            minLength: 1,
          }),
          description: Type.String({
            description: `Short explanation shown beneath the label. Max ${ASK_USER_QUESTIONS_DESCRIPTION_MAX} chars.`,
            maxLength: ASK_USER_QUESTIONS_DESCRIPTION_MAX,
          }),
          recommended: Type.Optional(
            Type.Object(
              {
                reason: Type.String({
                  description: `Why you suggest this option. Max ${ASK_USER_QUESTIONS_DESCRIPTION_MAX} chars.`,
                  maxLength: ASK_USER_QUESTIONS_DESCRIPTION_MAX,
                }),
              },
              {
                description:
                  "Mark this option as the one you suggest. Every question needs at least one recommended option — exactly one for a single-select question, one or more for a multi-select question.",
              },
            ),
          ),
        }),
        {
          minItems: ASK_USER_QUESTIONS_MIN_OPTIONS,
          maxItems: ASK_USER_QUESTIONS_MAX_OPTIONS,
        },
      ),
    }),
    {
      minItems: ASK_USER_QUESTIONS_MIN_QUESTIONS,
      maxItems: ASK_USER_QUESTIONS_MAX_QUESTIONS,
    },
  ),
});

type AskUserQuestionsParamsType = Static<typeof AskUserQuestionsParamsSchema>;

function paramsToQuestions(params: AskUserQuestionsParamsType): AskUserQuestion[] {
  return params.questions.map((q) => ({
    question: q.question,
    header: q.header,
    multiSelect: q.multiSelect,
    required: q.required ?? true,
    options: q.options.map((o) => ({
      label: o.label,
      description: o.description,
      ...(o.recommended ? { recommended: { reason: o.recommended.reason } } : {}),
    })),
  }));
}

const UNATTENDED_REFUSAL: Partial<Record<BuildToolOptions["source"], string>> = {
  scheduled:
    "ask_user_questions is unavailable in scheduled tasks (no user is available to answer). Provide the necessary context to the model directly instead.",
  subagent:
    "ask_user_questions is unavailable in a subagent session (no user is available to answer it). Decide from the task you were given, state the assumption you made, and continue.",
};

function errorEnvelope(message: string): {
  content: [{ type: "text"; text: string }];
  details: AskUserQuestionsDetails;
} {
  return {
    content: [{ type: "text", text: `Error: ${message}` }],
    details: { questions: [], pending: false, error: message },
  };
}

function postedNotice(questions: readonly AskUserQuestion[]): string {
  const count = questions.length;
  return [
    `Posted ${count === 1 ? "1 question" : `${count} questions`} to the user as a card in the conversation.`,
    "This turn is over: stop here and do not repeat the questions.",
    "The user's answers will reach you as their next user message. Pick up from that message on your next turn.",
    "Call ask_user_questions on its own, as the only tool call in your message, so the turn ends cleanly at the questions.",
  ].join(" ");
}

interface BuildToolOptions {
  postQuestions?: (toolCallId: string, questions: AskUserQuestion[]) => void;
  source: "user" | "scheduled" | "subagent" | "h5" | "dreaming" | "channel";
}

function makeTool({ postQuestions, source }: BuildToolOptions) {
  return defineTool<typeof AskUserQuestionsParamsSchema, AskUserQuestionsDetails>({
    name: ASK_USER_QUESTIONS_TOOL_NAME,
    label: "Ask User Questions",
    description:
      "Ask the user 1-5 multiple-choice questions and end your turn at the questions. Each question has 2-4 options with a short label and a longer description. Mark the option you suggest with `recommended: { reason: \"...\" }` — exactly one option on a single-select question, at least one on a multi-select question; the tool returns an error when a question has no recommendation. Set `multiSelect: true` to allow multiple selections. Questions are required by default; set `required: false` to let the user skip one. A free-text \"Other\" option is always appended automatically, so the user can always type a custom answer — do not add your own. The questions are posted to the user as a card and this turn ends immediately; the answers arrive as the user's next message, not as a tool result. Call it on its own, as the only tool call in your message. Do not call it from a context where no user is available (e.g. a scheduled task — the tool will return an error in that case).",
    parameters: AskUserQuestionsParamsSchema,
    executionMode: "sequential",
    promptSnippet: "Ask the user structured multiple-choice questions; your turn ends at the questions.",
    async execute(toolCallId, params) {
      if (!postQuestions) {
        log.warn("ask_user_questions called without postQuestions binding", {
          toolCallId,
          source,
        });
        return errorEnvelope("ask_user_questions is unavailable in this session (no UI bridge).");
      }

      const questions = paramsToQuestions(params);
      const validationError = validateAskUserQuestions({ questions });
      if (validationError) {
        return errorEnvelope(validationError);
      }

      const unattended = UNATTENDED_REFUSAL[source];
      if (unattended) {
        log.info("ask_user_questions short-circuited for unattended session", {
          toolCallId,
          source,
        });
        return errorEnvelope(unattended);
      }

      try {
        postQuestions(toolCallId, questions);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        log.warn("ask_user_questions could not be posted", { toolCallId, message });
        return errorEnvelope(`Questions could not be posted: ${message}`);
      }

      log.info("ask_user_questions posted", { toolCallId, questionCount: questions.length, source });
      return {
        content: [{ type: "text", text: postedNotice(questions) }],
        details: { questions, pending: true },
        terminate: true,
      };
    },
  });
}

export function buildAskUserQuestionsTool(opts: BuildToolOptions) {
  return [makeTool(opts)];
}