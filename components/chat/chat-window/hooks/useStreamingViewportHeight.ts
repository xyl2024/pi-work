"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  STREAMING_VIEWPORT_FALLBACK_HEIGHT_PX,
  resolveStreamingViewportHeight,
} from "@/lib/shared/streamingViewportHeight";

const STREAMING_VIEWPORT_SELECTOR = "[data-streaming-message-viewport]";

export interface UseStreamingViewportHeightOptions {
  active: boolean;
  transcriptRef: RefObject<HTMLDivElement | null>;
  userMessageRef: RefObject<HTMLDivElement | null>;
}

export interface UseStreamingViewportHeightResult {
  maxHeight: number;
  recalculate: () => void;
  didUserMessageGrow: () => boolean;
}

function toPixels(value: string): number {
  return Number.parseFloat(value) || 0;
}

function readTailSpaceHeight(transcript: HTMLElement, viewport: HTMLElement): number {
  let height =
    toPixels(window.getComputedStyle(transcript).paddingBottom) +
    toPixels(window.getComputedStyle(viewport).marginBottom);
  for (let sibling = viewport.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
    const style = window.getComputedStyle(sibling);
    height +=
      sibling.getBoundingClientRect().height +
      toPixels(style.marginTop) +
      toPixels(style.marginBottom);
  }
  return height;
}

function readLeadingSpaceHeight(viewport: HTMLElement, userMessage: HTMLElement | null): number {
  if (!userMessage) return 0;
  return Math.max(
    0,
    viewport.getBoundingClientRect().top - userMessage.getBoundingClientRect().top,
  );
}

export function useStreamingViewportHeight({
  active,
  transcriptRef,
  userMessageRef,
}: UseStreamingViewportHeightOptions): UseStreamingViewportHeightResult {
  const [maxHeight, setMaxHeight] = useState(STREAMING_VIEWPORT_FALLBACK_HEIGHT_PX);
  const frameRef = useRef<number | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const observedTargetsRef = useRef<Set<Element>>(new Set());
  const measuredLeadingRef = useRef(0);

  const measure = useCallback(() => {
    const transcript = transcriptRef.current;
    if (!transcript || transcript.clientHeight === 0) return;
    const viewport = transcript.querySelector<HTMLElement>(STREAMING_VIEWPORT_SELECTOR);
    if (!viewport) return;
    const leadingSpaceHeight = readLeadingSpaceHeight(viewport, userMessageRef.current);
    measuredLeadingRef.current = leadingSpaceHeight;
    setMaxHeight(
      resolveStreamingViewportHeight({
        transcriptClientHeight: transcript.clientHeight,
        leadingSpaceHeight,
        tailSpaceHeight: readTailSpaceHeight(transcript, viewport),
        windowHeight: window.innerHeight,
      }),
    );
  }, [transcriptRef, userMessageRef]);

  const didUserMessageGrow = useCallback(() => {
    const transcript = transcriptRef.current;
    const userMessage = userMessageRef.current;
    if (!transcript || !userMessage) return false;
    const viewport = transcript.querySelector<HTMLElement>(STREAMING_VIEWPORT_SELECTOR);
    if (!viewport) return false;
    return readLeadingSpaceHeight(viewport, userMessage) > measuredLeadingRef.current + 1;
  }, [transcriptRef, userMessageRef]);

  const schedule = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      measure();
    });
  }, [measure]);

  const observeTargets = useCallback(() => {
    const observer = observerRef.current;
    const transcript = transcriptRef.current;
    if (!observer || !transcript) return;
    const targets: Element[] = [transcript];
    const userMessage = userMessageRef.current;
    if (userMessage) targets.push(userMessage);
    const viewport = transcript.querySelector<HTMLElement>(STREAMING_VIEWPORT_SELECTOR);
    if (viewport) {
      targets.push(viewport);
      for (let sibling = viewport.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
        targets.push(sibling);
      }
    }
    const observed = observedTargetsRef.current;
    let changed = false;
    for (const target of observed) {
      if (!targets.includes(target)) {
        observer.unobserve(target);
        observed.delete(target);
        changed = true;
      }
    }
    for (const target of targets) {
      if (!observed.has(target)) {
        observer.observe(target);
        observed.add(target);
        changed = true;
      }
    }
    if (changed) schedule();
  }, [schedule, transcriptRef, userMessageRef]);

  useEffect(() => {
    if (!active) {
      setMaxHeight(STREAMING_VIEWPORT_FALLBACK_HEIGHT_PX);
      return;
    }
    const transcript = transcriptRef.current;
    if (!transcript || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(schedule);
    observerRef.current = observer;
    observedTargetsRef.current = new Set();
    observeTargets();
    schedule();
    return () => {
      observer.disconnect();
      observerRef.current = null;
      observedTargetsRef.current = new Set();
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, [active, observeTargets, schedule, transcriptRef]);

  useEffect(() => {
    if (!active) return;
    observeTargets();
  });

  return { maxHeight, recalculate: schedule, didUserMessageGrow };
}
