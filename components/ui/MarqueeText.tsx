"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import styles from "./MarqueeText.module.css";

const MARQUEE_GAP_PX = 32;
const MARQUEE_SPEED_PX_PER_MS = 0.05;

interface MarqueeTextProps {
  text: string;
  active?: boolean;
  style?: CSSProperties;
  className?: string;
}

interface MarqueeMetrics {
  overflowing: boolean;
  distance: number;
}

export function MarqueeText({ text, active = false, style, className }: MarqueeTextProps) {
  const viewportRef = useRef<HTMLSpanElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const [metrics, setMetrics] = useState<MarqueeMetrics>({ overflowing: false, distance: 0 });

  useEffect(() => {
    const viewport = viewportRef.current;
    const label = labelRef.current;
    if (!viewport || !label) return;
    const measure = () => {
      const labelWidth = label.scrollWidth;
      const overflowing = labelWidth > viewport.clientWidth + 1;
      const distance = overflowing ? labelWidth + MARQUEE_GAP_PX : 0;
      setMetrics((prev) =>
        prev.overflowing === overflowing && prev.distance === distance ? prev : { overflowing, distance },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(label);
    return () => observer.disconnect();
  }, [text]);

  const moving = metrics.overflowing && active;
  const duration = Math.round(metrics.distance / MARQUEE_SPEED_PX_PER_MS);

  return (
    <span
      ref={viewportRef}
      className={className ? `${styles.viewport} ${className}` : styles.viewport}
      data-overflow={metrics.overflowing ? "true" : undefined}
      data-active={moving ? "true" : undefined}
      style={
        {
          ...style,
          "--marquee-gap": `${MARQUEE_GAP_PX}px`,
          "--marquee-distance": `${metrics.distance}px`,
          "--marquee-duration": `${duration}ms`,
        } as CSSProperties
      }
    >
      <span className={styles.track}>
        <span ref={labelRef} className={styles.label}>
          {text}
        </span>
        <span aria-hidden className={`${styles.label} ${styles.clone}`}>
          {text}
        </span>
      </span>
    </span>
  );
}
