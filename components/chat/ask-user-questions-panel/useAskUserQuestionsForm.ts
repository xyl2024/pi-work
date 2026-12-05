"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { useAskUserQuestionsAnswerSubmit } from "@/hooks/askUserQuestionsStore";
import {
  hasUnansweredRequired,
  isOtherOptionLabel,
  type AskUserQuestion,
  type AskUserQuestionAnswer,
} from "@/lib/shared/ask-user-questions-tool-types";
import { AUTO_ADVANCE_MS } from "./constants";

export interface AskUserQuestionsFormArgs {
  sessionId: string | null;
  toolCallId: string;
  questions: AskUserQuestion[];
  submitDisabled: boolean;
}

export interface AskUserQuestionsForm {
  safeTab: number;
  count: number;
  question: AskUserQuestion | null;
  answers: AskUserQuestionAnswer[];
  otherTexts: Record<number, string>;
  submitting: boolean;
  submitError: string | null;
  activeTab: number;
  setActiveTab: Dispatch<SetStateAction<number>>;
  canSubmit: boolean;
  handleSubmit: () => void;
  handleTabListKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  updateSelection: (qIdx: number, label: string, checked: boolean, multi: boolean) => void;
  updateOtherText: (qIdx: number, text: string) => void;
  tabScrollRef: RefObject<HTMLDivElement | null>;
}

export function useAskUserQuestionsForm({
  sessionId,
  toolCallId,
  questions,
  submitDisabled,
}: AskUserQuestionsFormArgs): AskUserQuestionsForm {
  const submit = useAskUserQuestionsAnswerSubmit();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<AskUserQuestionAnswer[]>(() =>
    questions.map((_, i) => ({ questionIndex: i, selectedLabels: [], otherText: null })),
  );
  const [otherTexts, setOtherTexts] = useState<Record<number, string>>({});
  const [activeTab, setActiveTab] = useState(0);

  const answersRef = useRef<AskUserQuestionAnswer[]>([]);
  const otherTextsRef = useRef<Record<number, string>>({});
  const submittingRef = useRef(false);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);
  useEffect(() => {
    otherTextsRef.current = otherTexts;
  }, [otherTexts]);
  useEffect(() => {
    submittingRef.current = submitting;
  }, [submitting]);

  const count = questions.length;
  const safeTab = Math.min(Math.max(activeTab, 0), Math.max(count - 1, 0));

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    };
  }, []);

  const buildFinalAnswers = useCallback(
    (): AskUserQuestionAnswer[] =>
      questions.map((q, i) => {
        const a = answersRef.current[i] ?? {
          questionIndex: i,
          selectedLabels: [],
          otherText: null,
        };
        const hasOther = a.selectedLabels.some(isOtherOptionLabel);
        return {
          questionIndex: i,
          selectedLabels: a.selectedLabels,
          otherText: hasOther ? (otherTextsRef.current[i] ?? a.otherText ?? "").trim() : null,
        };
      }),
    [questions],
  );

  const doSubmit = useCallback(
    async (finalAnswers: AskUserQuestionAnswer[]) => {
      if (!sessionId) return;
      setSubmitting(true);
      setSubmitError(null);
      try {
        await submit(sessionId, toolCallId, finalAnswers);
      } catch (e) {
        setSubmitError(e instanceof Error ? e.message : String(e));
      } finally {
        setSubmitting(false);
      }
    },
    [sessionId, toolCallId, submit],
  );

  const canSubmit = useMemo(() => {
    if (submitting || submitDisabled) return false;
    return !hasUnansweredRequired(questions, answers);
  }, [questions, answers, submitting, submitDisabled]);

  const maybeAutoSubmit = useCallback(() => {
    if (!canSubmit) return;
    void doSubmit(buildFinalAnswers());
  }, [canSubmit, doSubmit, buildFinalAnswers]);

  const updateSelection = useCallback(
    (qIdx: number, label: string, checked: boolean, multi: boolean) => {
      setAnswers((prev) => {
        const next = prev.slice();
        const current = next[qIdx] ?? {
          questionIndex: qIdx,
          selectedLabels: [],
          otherText: null,
        };
        const isOther = isOtherOptionLabel(label);
        let labels: string[];
        if (checked && isOther) {
          labels = [label];
        } else if (checked) {
          const rest = current.selectedLabels.filter((l) => !isOtherOptionLabel(l));
          labels = multi
            ? rest.includes(label)
              ? rest
              : [...rest, label]
            : [label];
        } else {
          labels = multi
            ? current.selectedLabels.filter((l) => l !== label)
            : [];
        }
        const hasOther = labels.some(isOtherOptionLabel);
        next[qIdx] = {
          questionIndex: qIdx,
          selectedLabels: labels,
          otherText: hasOther
            ? (otherTextsRef.current[qIdx] ?? current.otherText ?? "")
            : null,
        };
        return next;
      });

      if (!multi && checked && !isOtherOptionLabel(label)) {
        if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
        const isLast = qIdx === count - 1;
        advanceTimerRef.current = setTimeout(() => {
          advanceTimerRef.current = null;
          if (isLast) {
            maybeAutoSubmit();
          } else {
            setActiveTab((cur) => Math.min(count - 1, cur + 1));
          }
        }, AUTO_ADVANCE_MS);
      }
    },
    [count, maybeAutoSubmit],
  );

  const updateOtherText = useCallback((qIdx: number, text: string) => {
    setOtherTexts((prev) => ({ ...prev, [qIdx]: text }));
    setAnswers((prev) => {
      const next = prev.slice();
      const cur = next[qIdx];
      if (!cur) return prev;
      if (!cur.selectedLabels.some(isOtherOptionLabel)) return prev;
      next[qIdx] = { ...cur, otherText: text };
      return next;
    });
  }, []);

  const handleSubmit = useCallback(() => {
    if (!canSubmit) return;
    void doSubmit(buildFinalAnswers());
  }, [canSubmit, doSubmit, buildFinalAnswers]);

  const handleTabListKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (count <= 1) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setActiveTab((i) => (i - 1 + count) % count);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setActiveTab((i) => (i + 1) % count);
      } else if (e.key === "Home") {
        e.preventDefault();
        setActiveTab(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setActiveTab(count - 1);
      }
    },
    [count],
  );

  useEffect(() => {
    tabScrollRef.current?.scrollTo({ top: 0 });
  }, [safeTab]);

  const question = questions[safeTab] ?? null;

  return {
    safeTab,
    count,
    question,
    answers,
    otherTexts,
    submitting,
    submitError,
    activeTab,
    setActiveTab,
    canSubmit,
    handleSubmit,
    handleTabListKeyDown,
    updateSelection,
    updateOtherText,
    tabScrollRef,
  };
}
