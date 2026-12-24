"use client";

import { memo, useEffect, useRef } from "react";
import {
  BAND_H,
  apexFlashColor,
  arrivalGlow,
  arrivalPhase,
  arrivalRise,
  buildFieldPalette,
  fieldBlockRadius,
  flashAt,
  flowAt,
  hexChannels,
  solveField,
  type FieldGrid,
} from "./thinkingApexField";

export const ThinkingApexField = memo(function ThinkingApexField({ accent }: { accent: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const accentChannels = hexChannels(accent);
    const flashChannels = hexChannels(apexFlashColor(accent));
    if (!accentChannels || !flashChannels) return;
    const palette = buildFieldPalette(accentChannels, flashChannels);
    const motionQuery =
      typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const motionReduced = () => motionQuery?.matches ?? false;
    let grid: FieldGrid | null = null;
    let frame = 0;
    let enteredAt = 0;
    let lastFrameAt = 0;

    const paintField = (now: number, still: boolean) => {
      if (!grid) return;
      const radius = fieldBlockRadius(grid);
      if (radius === 0) return;
      const seconds = still ? 0 : (now - enteredAt) / 1000;
      context.clearRect(0, 0, grid.widthDev, grid.heightDev);
      let lastStyle = "";
      for (const block of grid.blocks) {
        const phase = arrivalPhase(seconds, block.entrance);
        const rise = still ? 1 : arrivalRise(phase);
        if (rise === 0) continue;
        const flashShare = still ? 0 : flashAt(block, seconds);
        const flowShare = still ? 0 : flowAt(block, seconds);
        const glowShare = still ? 0 : arrivalGlow(phase);
        const over = glowShare + flowShare - glowShare * flowShare;
        const mix = flashShare + over - flashShare * over;
        const style = palette[Math.round(mix * 255)] ?? palette[0];
        context.globalAlpha = block.fade * rise;
        if (style !== lastStyle) {
          context.fillStyle = style;
          lastStyle = style;
        }
        context.beginPath();
        context.roundRect(block.x, block.y, block.size, block.size, radius);
        context.fill();
      }
      context.globalAlpha = 1;
    };

    const FRAME_GAP_MS = 500;

    const tick = (now: number) => {
      frame = 0;
      if (motionReduced()) {
        enteredAt = 0;
        return;
      }
      if (enteredAt === 0 || now - lastFrameAt > FRAME_GAP_MS) enteredAt = now;
      lastFrameAt = now;
      paintField(now, false);
      frame = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (frame !== 0 || motionReduced()) return;
      frame = requestAnimationFrame(tick);
    };

    const measure = () => {
      const cssWidth = canvas.clientWidth;
      if (cssWidth <= 0) return false;
      const dpr = Math.min(window.devicePixelRatio > 0 ? window.devicePixelRatio : 1, 2);
      const widthDev = Math.max(1, Math.round(cssWidth * dpr));
      const heightDev = Math.round(BAND_H * dpr);
      if (grid && canvas.width === widthDev && canvas.height === heightDev) return true;
      canvas.width = widthDev;
      canvas.height = heightDev;
      grid = solveField(widthDev, dpr);
      enteredAt = 0;
      return true;
    };

    const restart = () => {
      if (!measure()) return;
      enteredAt = 0;
      if (motionReduced()) paintField(performance.now(), true);
      else wake();
    };

    restart();

    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(restart);
    observer?.observe(canvas);

    const handleMotion = () => {
      if (motionReduced()) {
        if (frame !== 0) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        enteredAt = 0;
        paintField(performance.now(), true);
        return;
      }
      enteredAt = 0;
      wake();
    };
    motionQuery?.addEventListener("change", handleMotion);

    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      observer?.disconnect();
      motionQuery?.removeEventListener("change", handleMotion);
    };
  }, [accent]);

  return <canvas ref={canvasRef} aria-hidden="true" />;
});
