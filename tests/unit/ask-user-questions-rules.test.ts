import { describe, expect, it } from "vitest";
import {
  formatAnswersSummary,
  hasUnansweredRequired,
  optionIsRecommended,
  resolveOptionRecommendation,
  sanitizeAskUserQuestionAnswers,
  stripRecommendedSuffix,
  validateAskUserQuestions,
  type AskUserQuestion,
  type AskUserQuestionsParams,
} from "@/lib/shared/ask-user-questions-tool-types";

const question = (over: Partial<AskUserQuestion> = {}): AskUserQuestion => ({
  question: "Where should the new file go?",
  header: "Location",
  multiSelect: false,
  required: true,
  options: [
    {
      label: "src",
      description: "Next to the rest of the source.",
      recommended: { reason: "Keeps it discoverable." },
    },
    { label: "tests", description: "In the test tree." },
  ],
  ...over,
});

const params = (questions: AskUserQuestion[]): AskUserQuestionsParams => ({ questions });
const validate = (questions: AskUserQuestion[]) => validateAskUserQuestions(params(questions));

describe("recommended validation", () => {
  it("accepts a single-select question with exactly one recommended option", () => {
    expect(validate([question()])).toBeNull();
  });

  it("rejects a question that recommends nothing", () => {
    const q = question({
      options: [
        { label: "src", description: "Next to the source." },
        { label: "tests", description: "In the test tree." },
      ],
    });
    expect(validate([q])).toContain("recommended");
  });

  it("rejects two recommendations on a single-select question", () => {
    const q = question({
      options: [
        { label: "src", description: "a", recommended: { reason: "x" } },
        { label: "tests", description: "b", recommended: { reason: "y" } },
      ],
    });
    expect(validate([q])).toContain("exactly one");
  });

  it("accepts several recommendations on a multi-select question", () => {
    const q = question({
      multiSelect: true,
      options: [
        { label: "src", description: "a", recommended: { reason: "x" } },
        { label: "tests", description: "b", recommended: { reason: "y" } },
      ],
    });
    expect(validate([q])).toBeNull();
  });

  it("rejects a recommendation reason over the description limit", () => {
    const q = question({
      options: [
        {
          label: "src",
          description: "a",
          recommended: { reason: "x".repeat(201) },
        },
        { label: "tests", description: "b" },
      ],
    });
    expect(validate([q])).toContain("recommended.reason");
  });

  it("counts a (Recommended) label suffix as the question's recommendation", () => {
    const q = question({
      options: [
        { label: "src (Recommended)", description: "a" },
        { label: "tests", description: "b" },
      ],
    });
    expect(validate([q])).toBeNull();
  });
});

describe("recommendation suffix normalization", () => {
  it.each([
    ["src (Recommended)"],
    ["src (recommended)"],
    ["src (RECOMMENDED)"],
    ["src （推荐）"],
    ["src (推荐)"],
    ["src （Recommended）"],
  ])("strips the suffix from %s", (label) => {
    expect(stripRecommendedSuffix(label)).toEqual({ label: "src", stripped: true });
  });

  it("leaves ordinary labels alone", () => {
    expect(stripRecommendedSuffix("推荐算法")).toEqual({
      label: "推荐算法",
      stripped: false,
    });
    expect(stripRecommendedSuffix("不推荐")).toEqual({
      label: "不推荐",
      stripped: false,
    });
    expect(stripRecommendedSuffix("src")).toEqual({ label: "src", stripped: false });
  });

  it("lets the recommended field win, but still strips the suffix", () => {
    expect(
      resolveOptionRecommendation({
        label: "src (Recommended)",
        description: "a",
        recommended: { reason: "Fast." },
      }),
    ).toEqual({ label: "src", recommended: true, reason: "Fast." });
  });

  it("lights up a suffix-only recommendation with no reason", () => {
    expect(
      resolveOptionRecommendation({ label: "src (Recommended)", description: "a" }),
    ).toEqual({ label: "src", recommended: true, reason: null });
  });

  it("does not fold a recommendation into the answer", () => {
    const q = question();
    expect(optionIsRecommended(q.options[0])).toBe(true);
    expect(optionIsRecommended(q.options[1])).toBe(false);
    expect(
      hasUnansweredRequired(
        [q],
        [{ questionIndex: 0, selectedLabels: [], otherText: null }],
      ),
    ).toBe(true);
  });
});

describe("sanitizeAskUserQuestionAnswers", () => {
  it("keeps only labels the question actually offers", () => {
    const sanitized = sanitizeAskUserQuestionAnswers(
      [question()],
      [{ questionIndex: 0, selectedLabels: ["src", "not-an-option"], otherText: null }],
    );
    expect(sanitized).toEqual([
      { questionIndex: 0, selectedLabels: ["src"], otherText: null },
    ]);
  });

  it("fills in a skipped question and trims the Other text", () => {
    const sanitized = sanitizeAskUserQuestionAnswers(
      [question(), question({ header: "Style" })],
      [{ questionIndex: 0, selectedLabels: ["Other"], otherText: "  " + "x".repeat(10) + "  " }],
    );
    expect(sanitized).toEqual([
      { questionIndex: 0, selectedLabels: ["Other"], otherText: "x".repeat(10) },
      { questionIndex: 1, selectedLabels: [], otherText: null },
    ]);
  });

  it("drops the free text when Other is not selected", () => {
    const sanitized = sanitizeAskUserQuestionAnswers(
      [question()],
      [{ questionIndex: 0, selectedLabels: ["src"], otherText: "ignored" }],
    );
    expect(sanitized[0].otherText).toBeNull();
  });

  it("caps the Other text at the reply limit", () => {
    const sanitized = sanitizeAskUserQuestionAnswers(
      [question()],
      [{ questionIndex: 0, selectedLabels: ["Other"], otherText: "y".repeat(5000) }],
    );
    expect(sanitized[0].otherText).toHaveLength(4000);
  });
});

describe("formatAnswersSummary", () => {
  const questions = [question(), question({ header: "Style", question: "Which style?" })];

  it("names each question and the picked labels", () => {
    const summary = formatAnswersSummary(questions, [
      { questionIndex: 0, selectedLabels: ["src"], otherText: null },
      { questionIndex: 1, selectedLabels: ["tests"], otherText: null },
    ]);
    expect(summary).toContain("Where should the new file go?");
    expect(summary).toContain("Which style?");
    expect(summary).toContain("[Location]");
    expect(summary).toContain("→ src");
    expect(summary).toContain("→ tests");
  });

  it("expands Other into its free text", () => {
    const summary = formatAnswersSummary(questions, [
      { questionIndex: 0, selectedLabels: ["Other"], otherText: "a new folder" },
      { questionIndex: 1, selectedLabels: [], otherText: null },
    ]);
    expect(summary).toContain('Other: "a new folder"');
    expect(summary).toContain("(skipped)");
  });
});
