"use client";

import { useI18n } from "@/hooks/useI18n";
import {
  isQuestionAnswered,
  isOtherOptionLabel,
  stripRecommendedSuffix,
  type AskUserQuestion,
  type AskUserQuestionAnswer,
} from "@/lib/shared/ask-user-questions-tool-types";
import { resolveAskUserQuestionsCard } from "@/lib/shared/ask-user-questions-session";
import { Tooltip } from "@/components/ui/Tooltip";
import { QuestionCard } from "./QuestionCard";
import { useAskUserQuestionsForm } from "./useAskUserQuestionsForm";
import { useAskUserQuestionsRuntime } from "./runtime";
import { CARD_MAX_HEIGHT_PX } from "./constants";

export function AskUserQuestionsCard({ toolCallId, questions }: { toolCallId: string; questions: AskUserQuestion[] }) {
  const { cards, optimisticAnswers } = useAskUserQuestionsRuntime();
  const card = resolveAskUserQuestionsCard(toolCallId, questions, cards, optimisticAnswers);
  const resolvedQuestions = card.questions;
  return (
    <div
      role="group"
      aria-label={resolvedQuestions.length === 1 ? resolvedQuestions[0].header : undefined}
      style={{
        margin: "4px 0",
        background: "var(--bg-panel)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-md)",
        boxShadow: "var(--elevation-prominent)",
        display: "flex",
        flexDirection: "column",
        maxHeight: CARD_MAX_HEIGHT_PX,
        overflow: "hidden",
      }}
    >
      {card.answer ? (
        <AnsweredQuestions questions={resolvedQuestions} answers={card.answer} />
      ) : (
        <OpenQuestions key={toolCallId} toolCallId={toolCallId} questions={resolvedQuestions} />
      )}
    </div>
  );
}

function answerText(answer: AskUserQuestionAnswer): string {
  if (!isQuestionAnswered(answer)) return "";
  const labels = answer.selectedLabels.map((label) =>
    isOtherOptionLabel(label) ? (answer.otherText ?? "") : stripRecommendedSuffix(label).label,
  );
  return labels.filter((label) => label.length > 0).join(", ");
}

function AnsweredQuestions({
  questions,
  answers,
}: {
  questions: AskUserQuestion[];
  answers: readonly AskUserQuestionAnswer[];
}) {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 14px" }}>
      {questions.map((question, qIdx) => (
        <div key={qIdx} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          <span style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 }}>{question.question}</span>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text)", lineHeight: 1.5 }}>
            {answerText(answers[qIdx] ?? { questionIndex: qIdx, selectedLabels: [], otherText: null }) ||
              t("No answer")}
          </span>
        </div>
      ))}
    </div>
  );
}

function OpenQuestions({ toolCallId, questions }: { toolCallId: string; questions: AskUserQuestion[] }) {
  const { t } = useI18n();
  const { agentRunning } = useAskUserQuestionsRuntime();
  const form = useAskUserQuestionsForm({
    toolCallId,
    questions,
    submitDisabled: agentRunning,
  });
  const {
    safeTab,
    count,
    question,
    answers,
    otherTexts,
    submitting,
    submitError,
    setActiveTab,
    canSubmit,
    handleSubmit,
    handleTabListKeyDown,
    updateSelection,
    updateOtherText,
    tabScrollRef,
  } = form;

  const regionLabel = count === 1 ? questions[0].header : t("{n} questions", { n: count });

  return (
    <>
      {count > 1 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 2,
            padding: "8px 8px 0 10px",
            borderBottom: "1px solid var(--border)",
            flexShrink: 0,
          }}
        >
          <div
            role="tablist"
            aria-label={regionLabel}
            onKeyDown={handleTabListKeyDown}
            style={{ display: "flex", gap: 2, flex: 1, minWidth: 0, overflowX: "auto" }}
          >
            {questions.map((q, qIdx) => {
              const isActive = qIdx === safeTab;
              const answeredTab = isQuestionAnswered(answers[qIdx]);
              const tabColor = q.required ? "var(--accent)" : isActive ? "var(--text)" : "var(--text-muted)";
              return (
                <Tooltip key={qIdx} content={q.header} side="bottom">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-controls={`ask-card-tabpanel-${qIdx}`}
                    id={`ask-card-tab-${qIdx}`}
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => setActiveTab(qIdx)}
                    style={{
                      position: "relative",
                      padding: "6px 12px 8px 8px",
                      fontSize: 12,
                      fontFamily: "inherit",
                      fontWeight: isActive ? 600 : 400,
                      color: tabColor,
                      background: "transparent",
                      border: "none",
                      borderBottom: `2px solid ${isActive ? "var(--accent)" : "transparent"}`,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      transition: "color var(--dur-fast), border-color var(--dur-fast)",
                      flexShrink: 0,
                    }}
                  >
                    <span
                      aria-hidden
                      style={{
                        display: "inline-block",
                        width: 6,
                        height: 6,
                        borderRadius: "var(--radius-circle)",
                        background: answeredTab ? "var(--accent)" : "transparent",
                        border: answeredTab ? "none" : "1px solid var(--text-dim)",
                      }}
                    />
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        maxWidth: 96,
                      }}
                    >
                      {q.header}
                    </span>
                  </button>
                </Tooltip>
              );
            })}
          </div>
        </div>
      )}

      <div
        ref={tabScrollRef}
        role="tabpanel"
        id={`ask-card-tabpanel-${safeTab}`}
        aria-labelledby={`ask-card-tab-${safeTab}`}
        data-scroll-wide
        style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "10px 14px 4px 14px" }}
      >
        <div key={safeTab} className="askq-fade-up">
          {question && (
            <QuestionCard
              question={question}
              answer={answers[safeTab]}
              otherText={otherTexts[safeTab] ?? ""}
              onToggle={(label, checked) => updateSelection(safeTab, label, checked, question.multiSelect)}
              onOtherTextChange={(text) => updateOtherText(safeTab, text)}
            />
          )}
        </div>
      </div>

      {submitError && (
        <div style={{ padding: "0 14px", flexShrink: 0, fontSize: 11, color: "var(--error)" }}>{submitError}</div>
      )}

      <div
        style={{
          display: "flex",
          justifyContent: count > 1 ? "space-between" : "flex-end",
          alignItems: "center",
          gap: 8,
          padding: "8px 14px 10px 14px",
          borderTop: "1px solid var(--border)",
          flexShrink: 0,
        }}
      >
        {count > 1 && (
          <span style={{ display: "flex", alignItems: "center", gap: 2 }}>
            <button
              type="button"
              aria-label={t("Previous")}
              disabled={safeTab === 0}
              onClick={() => setActiveTab((cur) => Math.max(0, cur - 1))}
              className="askq-icon-btn"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <button
              type="button"
              aria-label={t("Next")}
              disabled={safeTab === count - 1}
              onClick={() => setActiveTab((cur) => Math.min(count - 1, cur + 1))}
              className="askq-icon-btn"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          </span>
        )}
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!canSubmit || submitting}
          style={{
            padding: "5px 14px",
            background: canSubmit ? "var(--accent)" : "var(--bg-hover)",
            border: `1px solid ${canSubmit ? "var(--accent)" : "var(--border)"}`,
            borderRadius: "var(--radius-sm)",
            color: canSubmit ? "var(--bg)" : "var(--text-dim)",
            cursor: canSubmit ? "pointer" : "not-allowed",
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          {t("Submit")}
        </button>
      </div>
    </>
  );
}
