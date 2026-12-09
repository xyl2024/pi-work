"use client";

import { useCallback, useEffect, useRef } from "react";
import { escapeLayers } from "@/lib/client/escape-layer";
import {
  resolveTopOverlay,
  type OverlayLayerId,
  type OverlayLayerScope,
  type OverlayOpenState,
} from "@/lib/shared/overlay-layers";
import { useEscapeKey } from "./useEscapeKey";

const ESCAPE_CLOSES_ITSELF: readonly OverlayLayerId[] = ["palette", "cwdPicker", "mainView"];

export interface OverlayHistoryOptions {
  scope: OverlayLayerScope;
  open: OverlayOpenState;
  onCloseLayer: (layer: OverlayLayerId) => void;
}

export function useOverlayHistory({ scope, open, onCloseLayer }: OverlayHistoryOptions): void {
  const top = resolveTopOverlay(open, scope);
  const topRef = useRef<OverlayLayerId | null>(top);
  topRef.current = top;
  const closeLayerRef = useRef(onCloseLayer);
  closeLayerRef.current = onCloseLayer;
  const pushedRef = useRef(false);
  const selfBackRef = useRef(false);

  const closeTop = useCallback(() => {
    const layer = topRef.current;
    if (layer === null) return false;
    closeLayerRef.current(layer);
    return true;
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (selfBackRef.current) {
        selfBackRef.current = false;
        return;
      }
      if (topRef.current === null) return;
      closeTop();
      window.history.pushState({ ...window.history.state, piOverlay: true }, "");
      pushedRef.current = true;
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, [closeTop]);

  useEffect(() => {
    if (top !== null) {
      if (pushedRef.current) return;
      window.history.pushState({ ...window.history.state, piOverlay: true }, "");
      pushedRef.current = true;
      return;
    }
    if (!pushedRef.current) return;
    pushedRef.current = false;
    selfBackRef.current = true;
    window.history.back();
  }, [top]);

  useEffect(() => {
    if (top === null || top === "mainView") return;
    return escapeLayers.push(top);
  }, [top]);

  const handleEscape = useCallback(
    (event: KeyboardEvent) => {
      if (escapeLayers.active() !== topRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      closeTop();
    },
    [closeTop],
  );

  useEscapeKey(top !== null && !ESCAPE_CLOSES_ITSELF.includes(top), handleEscape);
}
