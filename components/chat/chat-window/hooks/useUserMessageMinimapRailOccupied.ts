"use client";

import { useCallback, useState, type FocusEvent } from "react";

export interface UserMessageMinimapRailOccupiedProps {
  readonly onPointerEnter: () => void;
  readonly onPointerLeave: () => void;
  readonly onFocus: () => void;
  readonly onBlur: (event: FocusEvent<HTMLElement>) => void;
}

export interface UserMessageMinimapRailOccupiedState {
  readonly occupied: boolean;
  readonly railProps: UserMessageMinimapRailOccupiedProps;
}

export function useUserMessageMinimapRailOccupied(): UserMessageMinimapRailOccupiedState {
  const [occupied, setOccupied] = useState(false);
  const onPointerEnter = useCallback(() => setOccupied(true), []);
  const onPointerLeave = useCallback(() => setOccupied(false), []);
  const onFocus = useCallback(() => setOccupied(true), []);
  const onBlur = useCallback((event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) return;
    setOccupied(false);
  }, []);
  return { occupied, railProps: { onPointerEnter, onPointerLeave, onFocus, onBlur } };
}
