"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export const TRANSCRIPT_GROWTH_SETTLE_GRACE_MS = 500;

export interface UseTranscriptGrowthFollowOptions {
  active: boolean;
  transcriptRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  userMessageRef: RefObject<HTMLDivElement | null>;
  onHeightIncrease: (heightDelta: number) => void;
  onUserMessageGrowth: () => void;
}

export function useTranscriptGrowthFollow({
  active,
  transcriptRef,
  contentRef,
  userMessageRef,
  onHeightIncrease,
  onUserMessageGrowth,
}: UseTranscriptGrowthFollowOptions): void {
  const [settling, setSettling] = useState(false);
  const observing = active || settling;
  const contentHeightRef = useRef(0);
  const userMessageHeightRef = useRef(0);
  const observerRef = useRef<ResizeObserver | null>(null);
  const observedContentRef = useRef<Element | null>(null);
  const observedUserMessageRef = useRef<Element | null>(null);

  const sample = useCallback(() => {
    const transcript = transcriptRef.current;
    const content = contentRef.current;
    if (!transcript || !content || transcript.clientHeight === 0) return;
    const contentHeight = content.offsetHeight;
    const heightDelta = contentHeight - contentHeightRef.current;
    contentHeightRef.current = contentHeight;
    const userMessageHeight = userMessageRef.current?.offsetHeight ?? 0;
    const userMessageGrew = userMessageHeight > userMessageHeightRef.current;
    userMessageHeightRef.current = userMessageHeight;
    if (heightDelta <= 0) return;
    if (userMessageGrew) onUserMessageGrowth();
    else onHeightIncrease(heightDelta);
  }, [contentRef, onHeightIncrease, onUserMessageGrowth, transcriptRef, userMessageRef]);

  const bind = useCallback(() => {
    const observer = observerRef.current;
    if (!observer) return;
    const content = contentRef.current;
    if (observedContentRef.current !== content) {
      if (observedContentRef.current) observer.unobserve(observedContentRef.current);
      if (content) {
        observer.observe(content);
        contentHeightRef.current = content.offsetHeight;
      }
      observedContentRef.current = content;
    }
    const userMessage = userMessageRef.current;
    if (observedUserMessageRef.current !== userMessage) {
      if (observedUserMessageRef.current) observer.unobserve(observedUserMessageRef.current);
      if (userMessage) {
        observer.observe(userMessage);
        userMessageHeightRef.current = userMessage.offsetHeight;
      }
      observedUserMessageRef.current = userMessage;
    }
  }, [contentRef, userMessageRef]);

  useEffect(() => {
    if (active) {
      setSettling(false);
      return;
    }
    setSettling(true);
    const timer = window.setTimeout(() => setSettling(false), TRANSCRIPT_GROWTH_SETTLE_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, [active]);

  useEffect(() => {
    if (!observing || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sample);
    observerRef.current = observer;
    observedContentRef.current = null;
    observedUserMessageRef.current = null;
    contentHeightRef.current = 0;
    userMessageHeightRef.current = 0;
    bind();
    return () => {
      observer.disconnect();
      observerRef.current = null;
      observedContentRef.current = null;
      observedUserMessageRef.current = null;
    };
  }, [bind, observing, sample]);

  useEffect(() => {
    if (!observing) return;
    bind();
  });
}
