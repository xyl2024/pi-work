"use client";

import { useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { Tooltip } from "@/components/ui/Tooltip";
import { useI18n } from "@/hooks/useI18n";
import { HIGHLIGHT_DURATION_MS } from "./chat-window/hooks/useJumpHighlight";
import {
  formatUserMessageMinimapPreview,
  resolveUserMessageMinimapOverflow,
  USER_MESSAGE_MINIMAP_EDGE_EPSILON_PX,
  USER_MESSAGE_MINIMAP_MIN_ITEMS,
  userMessageMinimapCenteredScrollTop,
  type UserMessageMinimapItem,
  type UserMessageMinimapOverflow,
} from "@/lib/shared/user-message-minimap";
import styles from "./UserMessageMinimap.module.css";

interface Props {
  items: readonly UserMessageMinimapItem[];
  ready: boolean;
  narrow: boolean;
  onSelect: (item: UserMessageMinimapItem) => void;
  activeVisibleIndex: number | null;
}

const NO_OVERFLOW: UserMessageMinimapOverflow = {
  overflowing: false,
  showTopFade: false,
  showBottomFade: false,
};

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function UserMessageMinimap({ items, ready, narrow, onSelect, activeVisibleIndex }: Props) {
  const { t } = useI18n();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [rovingId, setRovingId] = useState<string | null>(null);
  const [jumpingId, setJumpingId] = useState<string | null>(null);
  const [occupied, setOccupied] = useState(false);
  const [overflow, setOverflow] = useState<UserMessageMinimapOverflow>(NO_OVERFLOW);
  const viewportRef = useRef<HTMLDivElement>(null);
  const tickRefs = useRef(new Map<string, HTMLButtonElement>());
  const jumpingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerInsideRef = useRef(false);
  const focusInsideRef = useRef(false);
  const visible = ready && !narrow && items.length >= USER_MESSAGE_MINIMAP_MIN_ITEMS;

  const reportOccupied = useCallback(() => {
    setOccupied(pointerInsideRef.current || focusInsideRef.current);
  }, []);

  const clearJumpingTimer = useCallback(() => {
    if (jumpingTimerRef.current === null) return;
    clearTimeout(jumpingTimerRef.current);
    jumpingTimerRef.current = null;
  }, []);

  useEffect(() => clearJumpingTimer, [clearJumpingTimer]);

  const selectItem = useCallback(
    (item: UserMessageMinimapItem) => {
      onSelect(item);
      clearJumpingTimer();
      if (item.visibleIndex === activeVisibleIndex) {
        setJumpingId(null);
        return;
      }
      setJumpingId(item.id);
      jumpingTimerRef.current = setTimeout(() => {
        jumpingTimerRef.current = null;
        setJumpingId(null);
      }, HIGHLIGHT_DURATION_MS);
    },
    [activeVisibleIndex, clearJumpingTimer, onSelect],
  );

  const measureOverflow = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const next = resolveUserMessageMinimapOverflow({
      scrollTop: viewport.scrollTop,
      clientHeight: viewport.clientHeight,
      scrollHeight: viewport.scrollHeight,
    });
    setOverflow((current) =>
      current.overflowing === next.overflowing &&
      current.showTopFade === next.showTopFade &&
      current.showBottomFade === next.showBottomFade
        ? current
        : next,
    );
  }, []);

  useEffect(() => {
    if (!visible) return;
    measureOverflow();
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [visible, items, measureOverflow]);

  useEffect(() => {
    if (!visible || occupied || !overflow.overflowing || activeVisibleIndex === null) return;
    const viewport = viewportRef.current;
    const tick = viewport?.querySelector<HTMLElement>(`[data-visible-index="${activeVisibleIndex}"]`);
    if (!viewport || !tick) return;
    const viewportRect = viewport.getBoundingClientRect();
    const tickRect = tick.getBoundingClientRect();
    const top = userMessageMinimapCenteredScrollTop({
      itemTop: tickRect.top - viewportRect.top + viewport.scrollTop,
      itemHeight: tickRect.height,
      clientHeight: viewport.clientHeight,
      scrollHeight: viewport.scrollHeight,
    });
    if (Math.abs(top - viewport.scrollTop) < USER_MESSAGE_MINIMAP_EDGE_EPSILON_PX) return;
    viewport.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [activeVisibleIndex, items, occupied, overflow.overflowing, visible]);

  if (!visible) return null;

  const hoveredItem = items.find((item) => item.id === hoveredId) ?? null;
  const focusedItem = items.find((item) => item.id === focusedId) ?? null;
  const activeItem = items.find((item) => item.visibleIndex === activeVisibleIndex) ?? null;
  const rovingItem = items.find((item) => item.id === rovingId) ?? activeItem ?? items[0] ?? null;
  const previewItemId = (hoveredItem ?? focusedItem)?.id ?? null;

  const handleRailPointerEnter = () => {
    pointerInsideRef.current = true;
    reportOccupied();
  };

  const handleRailPointerLeave = () => {
    pointerInsideRef.current = false;
    setHoveredId(null);
    reportOccupied();
  };

  const handleRailFocus = () => {
    focusInsideRef.current = true;
    reportOccupied();
  };

  const handleRailBlur = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    focusInsideRef.current = false;
    setFocusedId(null);
    reportOccupied();
  };

  const handleTickKeyDown = (event: KeyboardEvent<HTMLButtonElement>, item: UserMessageMinimapItem, index: number) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const nextIndex = event.key === "ArrowDown" ? Math.min(items.length - 1, index + 1) : Math.max(0, index - 1);
      if (nextIndex === index) return;
      const nextItem = items[nextIndex];
      setHoveredId(null);
      setFocusedId(nextItem.id);
      setRovingId(nextItem.id);
      tickRefs.current.get(nextItem.id)?.focus();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectItem(item);
    }
  };

  return (
    <nav
      className={styles.rail}
      aria-label={t("User message minimap")}
      data-user-message-minimap
      data-occupied={occupied ? "true" : "false"}
      onPointerEnter={handleRailPointerEnter}
      onPointerLeave={handleRailPointerLeave}
      onFocus={handleRailFocus}
      onBlur={handleRailBlur}
    >
      <div
        ref={viewportRef}
        className={styles.viewport}
        data-minimap-viewport
        data-overflow={overflow.overflowing ? "true" : "false"}
        data-hide-v-scrollbar
        onScroll={measureOverflow}
      >
        <div className={styles.ticks} role="list">
          {items.map((item, index) => (
            <Tooltip
              key={item.id}
              content={<span className={styles.preview}>{formatUserMessageMinimapPreview(item.preview, t)}</span>}
              side="left"
              delayDuration={0}
              open={previewItemId === item.id}
              maxWidth={280}
            >
              <button
                type="button"
                role="listitem"
                aria-label={formatUserMessageMinimapPreview(item.preview, t)}
                className={styles.tick}
                data-minimap-item-id={item.id}
                data-visible-index={item.visibleIndex}
                data-state={
                  item.id === jumpingId ? "jumping" : item.visibleIndex === activeVisibleIndex ? "active" : "idle"
                }
                tabIndex={item.id === rovingItem?.id ? 0 : -1}
                ref={(element) => {
                  if (element) tickRefs.current.set(item.id, element);
                  else tickRefs.current.delete(item.id);
                }}
                onPointerEnter={() => setHoveredId(item.id)}
                onPointerLeave={() => setHoveredId((current) => (current === item.id ? null : current))}
                onFocus={() => {
                  setFocusedId(item.id);
                  setRovingId(item.id);
                }}
                onBlur={() => setFocusedId((current) => (current === item.id ? null : current))}
                onKeyDown={(event) => handleTickKeyDown(event, item, index)}
                onClick={() => selectItem(item)}
              />
            </Tooltip>
          ))}
        </div>
      </div>
      {overflow.showTopFade && <div aria-hidden className={styles.fadeTop} data-minimap-fade="top" />}
      {overflow.showBottomFade && <div aria-hidden className={styles.fadeBottom} data-minimap-fade="bottom" />}
    </nav>
  );
}
