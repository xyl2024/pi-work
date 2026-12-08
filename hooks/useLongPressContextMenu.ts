"use client";

import { useEffect } from "react";
import {
  LONG_PRESS_DURATION_MS,
  LONG_PRESS_EXEMPT_SELECTOR,
  createLongPressState,
  reduceLongPress,
  type LongPressState,
} from "@/lib/client/long-press";
import { markTouchCompatMouseSuppression } from "@/lib/client/touch-compat";

interface TouchPoint {
  clientX: number;
  clientY: number;
}

export function useLongPressContextMenu(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    let state: LongPressState = createLongPressState();
    let target: HTMLElement | null = null;
    let point: TouchPoint | null = null;
    let timer: number | null = null;
    let opened = false;

    const clearTimer = () => {
      if (timer === null) return;
      window.clearTimeout(timer);
      timer = null;
    };

    const reset = () => {
      clearTimer();
      target = null;
      point = null;
      opened = false;
      state = createLongPressState();
    };

    const fire = () => {
      timer = null;
      state = reduceLongPress(state, { type: "tick", at: Date.now() });
      const element = target;
      const at = point;
      if (state.phase !== "fired" || !element || !at) return;
      target = null;
      const handled = !element.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: at.clientX,
          clientY: at.clientY,
          button: 2,
        }),
      );
      if (!handled) return;
      opened = true;
      markTouchCompatMouseSuppression();
    };

    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches.length === 1 ? event.touches[0] : null;
      const element = event.target instanceof HTMLElement ? event.target : null;
      if (!touch || !element || element.closest(LONG_PRESS_EXEMPT_SELECTOR)) {
        reset();
        return;
      }
      clearTimer();
      target = element;
      point = { clientX: touch.clientX, clientY: touch.clientY };
      state = reduceLongPress(state, {
        type: "start",
        x: point.clientX,
        y: point.clientY,
        at: Date.now(),
      });
      timer = window.setTimeout(fire, LONG_PRESS_DURATION_MS);
    };

    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch || state.phase !== "pending") return;
      state = reduceLongPress(state, { type: "move", x: touch.clientX, y: touch.clientY });
      if (state.phase === "cancelled") {
        clearTimer();
        target = null;
      }
    };

    const onTouchEnd = (event: TouchEvent) => {
      const handled = opened;
      reset();
      if (handled) event.preventDefault();
    };

    window.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    window.addEventListener("touchmove", onTouchMove, { capture: true, passive: true });
    window.addEventListener("touchend", onTouchEnd, { capture: true, passive: false });
    window.addEventListener("touchcancel", reset, { capture: true, passive: true });
    return () => {
      reset();
      window.removeEventListener("touchstart", onTouchStart, true);
      window.removeEventListener("touchmove", onTouchMove, true);
      window.removeEventListener("touchend", onTouchEnd, true);
      window.removeEventListener("touchcancel", reset, true);
    };
  }, [enabled]);
}
