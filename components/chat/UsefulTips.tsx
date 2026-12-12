"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useSettings } from "@/hooks/settingsStore";
import { DEFAULT_TIP_KEYS, pickNextTipIndex } from "@/lib/shared/useful-tips";
import { ICONS } from "@/components/ui/icons";

const ROTATE_INTERVAL_MS = 10_000;
const FADE_MS = 160;

export function UsefulTips() {
  const { t } = useI18n();
  const settings = useSettings();
  const configured = settings?.tips ?? null;
  const tips = configured ?? DEFAULT_TIP_KEYS;
  const listKey = tips.join("\n");

  const [index, setIndex] = useState(() => (tips.length > 0 ? Math.floor(Math.random() * tips.length) : -1));
  const [visible, setVisible] = useState(true);
  const swapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    swapTimerRef.current = null;
    setVisible(true);
    setIndex(tips.length > 0 ? Math.floor(Math.random() * tips.length) : -1);
  }, [listKey, tips.length]);

  useEffect(
    () => () => {
      if (swapTimerRef.current) clearTimeout(swapTimerRef.current);
    },
    [],
  );

  const rotate = useCallback(() => {
    if (tips.length <= 1) return;
    if (swapTimerRef.current) clearTimeout(swapTimerRef.current);
    setVisible(false);
    swapTimerRef.current = setTimeout(() => {
      swapTimerRef.current = null;
      setIndex((prev) => pickNextTipIndex(prev, tips.length));
      setVisible(true);
    }, FADE_MS);
  }, [tips.length]);

  useEffect(() => {
    if (tips.length <= 1) return;
    const timer = setInterval(rotate, ROTATE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [tips.length, rotate, index]);

  if (index < 0) return null;
  const BulbIcon = ICONS.lightbulb;
  const text = configured ? tips[index] : t(DEFAULT_TIP_KEYS[index] ?? tips[index] ?? "");

  return (
    <button
      type="button"
      className="useful-tip"
      data-visible={visible}
      onClick={rotate}
      style={{
        marginTop: 6,
        marginBottom: 24,
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        borderRadius: "var(--radius-pill)",
        border: "none",
        background: "transparent",
        cursor: "pointer",
        fontFamily: "var(--font-sans)",
        fontSize: 12,
        color: "var(--text-muted)",
        maxWidth: 640,
      }}
    >
      <BulbIcon size={13} style={{ flexShrink: 0, color: "var(--text-dim)" }} />
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{text}</span>
    </button>
  );
}
