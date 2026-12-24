"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useI18n } from "@/hooks/useI18n";
import { PopoverPortal, useDismissableLayer } from "@/components/ui/popover";
import { chatInputMetrics } from "./chat-input/metrics";
import { ThinkingApexField } from "./ThinkingApexField";
import styles from "./ThinkingPicker.module.css";

export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export const THINKING_LEVEL_COLOR: Record<ThinkingLevel, string> = {
  off: "#94a3b8",
  minimal: "#38bdf8",
  low: "#3b82f6",
  medium: "#8b5cf6",
  high: "#f97316",
  xhigh: "#ef4444",
  max: "#b91c1c",
};

const WHEEL_THROTTLE_MS = 150;
const KNOB_WIDTH_PX = 16;

export function nextThinkingLevel(
  current: ThinkingLevel,
  available: readonly ThinkingLevel[],
  direction: 1 | -1 = 1,
): ThinkingLevel | null {
  if (available.length === 0) return null;
  const idx = available.indexOf(current);
  const nextIdx = (((idx + direction) % available.length) + available.length) % available.length;
  const next = available[nextIdx];
  return next === current ? null : next;
}

export function availableThinkingLevelsOf(available: readonly string[] | null | undefined): ThinkingLevel[] {
  return THINKING_LEVELS.filter((lvl) => (available ? available.includes(lvl) : true));
}

function levelRatio(index: number, count: number): number {
  if (count === 0) return 0;
  if (count === 1) return 1;
  return Math.min(count - 1, Math.max(0, index)) / (count - 1);
}

function railPosition(ratio: number): string {
  return `calc(${ratio.toFixed(4)} * (100% - ${KNOB_WIDTH_PX}px))`;
}

function fillWidth(ratio: number): string {
  return `calc(${ratio.toFixed(4)} * (100% - ${KNOB_WIDTH_PX}px) + ${KNOB_WIDTH_PX / 2}px)`;
}

export function ThinkingSlider({
  steps,
  activeIndex,
  color,
  valueText,
  ariaLabel,
  onPick,
}: {
  steps: readonly ThinkingLevel[];
  activeIndex: number;
  color: string;
  valueText: string;
  ariaLabel: string;
  onPick: (level: ThinkingLevel) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const count = steps.length;
  const ratio = dragRatio ?? levelRatio(activeIndex, count);

  const ratioAt = (clientX: number): number => {
    const track = trackRef.current;
    if (!track || count === 0) return 0;
    const rect = track.getBoundingClientRect();
    const span = rect.width - KNOB_WIDTH_PX;
    if (span <= 0) return levelRatio(activeIndex, count);
    return Math.min(1, Math.max(0, (clientX - rect.left - KNOB_WIDTH_PX / 2) / span));
  };

  const indexAt = (value: number): number => {
    if (count < 2) return 0;
    return Math.min(count - 1, Math.max(0, Math.round(value * (count - 1))));
  };

  const pickIndex = (next: number) => {
    if (next < 0 || next >= count || next === activeIndex) return;
    const level = steps[next];
    if (level) onPick(level);
  };

  const liveIndex = dragRatio === null ? activeIndex : indexAt(dragRatio);
  const apex = count > 1 && liveIndex === count - 1;

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || count === 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    if (typeof event.currentTarget.setPointerCapture === "function") {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setDragRatio(ratioAt(event.clientX));
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRatio === null) return;
    setDragRatio(ratioAt(event.clientX));
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRatio === null) return;
    const next = indexAt(ratioAt(event.clientX));
    setDragRatio(null);
    pickIndex(next);
  };

  const handlePointerCancel = () => setDragRatio(null);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (count === 0) return;
    const base = activeIndex < 0 ? 0 : activeIndex;
    let next = base;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = Math.max(0, base - 1);
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") next = Math.min(count - 1, base + 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    else return;
    event.preventDefault();
    event.stopPropagation();
    pickIndex(next);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={count > 0 ? 0 : -1}
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={Math.max(0, count - 1)}
      aria-valuenow={count > 0 && activeIndex >= 0 ? activeIndex : undefined}
      aria-valuetext={valueText}
      aria-disabled={count === 0 ? true : undefined}
      className={styles.track}
      data-dragging={dragRatio !== null ? "true" : undefined}
      data-apex={apex ? "" : undefined}
      style={{ "--level-color": color } as CSSProperties}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onKeyDown={handleKeyDown}
    >
      <div className={styles.fill} style={{ width: count === 0 ? 0 : fillWidth(ratio) }} />
      {apex && (
        <div className={styles.matrix}>
          <ThinkingApexField accent={color} />
        </div>
      )}
      <div className={styles.knob} style={{ left: railPosition(count === 0 ? 0 : ratio) }} />
    </div>
  );
}

export function ThinkingPicker({
  thinkingLevel,
  onThinkingLevelChange,
  availableThinkingLevels,
  thinkingLevelMap,
}: {
  thinkingLevel: ThinkingLevel | undefined;
  onThinkingLevelChange: (level: ThinkingLevel) => void;
  availableThinkingLevels?: string[] | null;
  thinkingLevelMap?: Record<string, string | null> | null;
}) {
  const { t } = useI18n();

  const currentLevel: ThinkingLevel = thinkingLevel ?? "off";
  const mappedVal = thinkingLevelMap ? thinkingLevelMap[currentLevel] : undefined;
  const currentDisplay = mappedVal != null && mappedVal !== currentLevel ? mappedVal : currentLevel;

  const availableLevels = useMemo<readonly ThinkingLevel[]>(
    () => availableThinkingLevelsOf(availableThinkingLevels),
    [availableThinkingLevels],
  );

  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const dismiss = useCallback(() => setOpen(false), []);
  useDismissableLayer({
    enabled: open,
    containerRef: triggerRef,
    contentRef: cardRef,
    triggerRef,
    onDismiss: dismiss,
  });

  const cycleTo = (direction: 1 | -1) => {
    const next = nextThinkingLevel(currentLevel, availableLevels, direction);
    if (next) onThinkingLevelChange(next);
  };

  const wheelLockRef = useRef(false);
  const handleWheel = (e: React.WheelEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (wheelLockRef.current) return;
    const direction: 1 | -1 = e.deltaY > 0 ? 1 : -1;
    cycleTo(direction);
    wheelLockRef.current = true;
    window.setTimeout(() => {
      wheelLockRef.current = false;
    }, WHEEL_THROTTLE_MS);
  };

  const [animKey, setAnimKey] = useState(0);
  const lastDisplayRef = useRef(currentDisplay);
  useEffect(() => {
    if (lastDisplayRef.current !== currentDisplay) {
      lastDisplayRef.current = currentDisplay;
      setAnimKey((k) => k + 1);
    }
  }, [currentDisplay]);

  const levelColor = THINKING_LEVEL_COLOR[currentLevel];

  return (
    <>
      <button
        ref={triggerRef}
        data-hit
        data-hit-surface
        type="button"
        onClick={() => setOpen((value) => !value)}
        onWheel={handleWheel}
        aria-label={`${t("Thinking level")}: ${currentDisplay}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          height: chatInputMetrics.toolbarButton,
          padding: chatInputMetrics.toolbarLabelPadding,
          flexShrink: 0,
          background: open ? "var(--bg-hover)" : "none",
          border: "none",
          borderRadius: chatInputMetrics.toolbarRadius,
          color: levelColor,
          cursor: "pointer",
          fontSize: chatInputMetrics.font,
          fontWeight: 500,
          whiteSpace: "nowrap",
          fontFamily: "var(--font-mono)",
          transition: "background var(--dur-base), color var(--dur-base)",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = "var(--bg-hover)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = open ? "var(--bg-hover)" : "none";
        }}
      >
        <span key={animKey} className="thinking-picker-label">
          {currentDisplay}
        </span>
      </button>
      <PopoverPortal
        open={open}
        triggerRef={triggerRef}
        popoverRef={cardRef}
        align="end"
        gap={8}
        ariaLabel={t("Thinking level")}
      >
        <div ref={cardRef} className={styles.card}>
          <div className={styles.head}>
            <span className={styles.label}>{t("Thinking level")}</span>
            <span className={styles.value} style={{ color: levelColor }}>
              {currentDisplay}
            </span>
          </div>
          <div className={styles.ends}>
            <span>{t("Faster")}</span>
            <span>{t("Smarter")}</span>
          </div>
          <ThinkingSlider
            steps={availableLevels}
            activeIndex={availableLevels.indexOf(currentLevel)}
            color={levelColor}
            valueText={currentDisplay}
            ariaLabel={t("Thinking level")}
            onPick={onThinkingLevelChange}
          />
        </div>
      </PopoverPortal>
    </>
  );
}
