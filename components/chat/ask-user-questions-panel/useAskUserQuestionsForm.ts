"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  hasUnansweredRequired,
  isOtherOptionLabel,
  type AskUserQuestion,
  type AskUserQuestionAnswer,
} from "@/lib/shared/ask-user-questions-tool-types";
import { useAskUserQuestionsRuntime } from "./runtime";
import { AUTO_ADVANCE_MS } from "./constants";

export interface AskUserQuestionsFormArgs {
  toolCallId: string;
  questions: AskUserQuestion[];
  submitDisabled: boolean;
  answeredAnswers: AskUserQuestionAnswer[] | null;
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
  toolCallId,
  questions,
  submitDisabled,
  answeredAnswers,
}: AskUserQuestionsFormArgs): AskUserQuestionsForm {
  const { sessionId, submit } = useAskUserQuestionsRuntime();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [draftAnswers, setDraftAnswers] = useState<AskUserQuestionAnswer[]>(() =>
    questions.map((_, i) => ({ questionIndex: i, selectedLabels: [], otherText: null })),
  );
  const [draftOtherTexts, setDraftOtherTexts] = useState<Record<number, string>>({});
  const [activeTab, setActiveTab] = useState(0);
  const answers = answeredAnswers ?? draftAnswers;
  const otherTexts = useMemo(() => {
    if (!answeredAnswers) return draftOtherTexts;
    const texts: Record<number, string> = {};
    answeredAnswers.forEach((a, i) => {
      if (a.otherText !== null) texts[i] = a.otherText;
    });
    return texts;
  }, [answeredAnswers, draftOtherTexts]);

  const answersRef = useRef<AskUserQuestionAnswer[]>([]);
  const otherTextsRef = useRef<Record<number, string>>({});
  const submittingRef = useRef(false);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);
  useEffect(() => {
    otherTextsRef.current = draftOtherTexts;
  }, [draftOtherTexts]);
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
        await submit(toolCallId, finalAnswers);
      } catch (e) {
        setSubmitError(e instanceof Error ? e.message : String(e));
      } finally {
        setSubmitting(false);
      }
    },
    [sessionId, toolCallId, submit],
  );

  const canSubmit = useMemo(() => {
    if (submitting || submitDisabled || answeredAnswers) return false;
    return !hasUnansweredRequired(questions, answers);
  }, [questions, answers, submitting, submitDisabled, answeredAnswers]);

  const updateSelection = useCallback(
    (qIdx: number, label: string, checked: boolean, multi: boolean) => {
      setDraftAnswers((prev) => {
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
          labels = multi ? (rest.includes(label) ? rest : [...rest, label]) : [label];
        } else {
          labels = multi ? current.selectedLabels.filter((l) => l !== label) : [];
        }
        const hasOther = labels.some(isOtherOptionLabel);
        next[qIdx] = {
          questionIndex: qIdx,
          selectedLabels: labels,
          otherText: hasOther ? (otherTextsRef.current[qIdx] ?? current.otherText ?? "") : null,
        };
        return next;
      });

      if (!multi && checked && !isOtherOptionLabel(label) && qIdx < count - 1) {
        if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
        advanceTimerRef.current = setTimeout(() => {
          advanceTimerRef.current = null;
          setActiveTab((cur) => Math.min(count - 1, cur + 1));
        }, AUTO_ADVANCE_MS);
      }
    },
    [count],
  );

  const updateOtherText = useCallback((qIdx: number, text: string) => {
    setDraftOtherTexts((prev) => ({ ...prev, [qIdx]: text }));
    setDraftAnswers((prev) => {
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
