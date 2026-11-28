"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { mainViewListKeyAction } from "@/lib/shared/main-view-keys";
import { stepMainViewSelection } from "@/lib/shared/main-view-selection";

export interface MainViewListNavOptions {
  ids: readonly string[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export interface MainViewListNav {
  containerRef: RefObject<HTMLDivElement | null>;
  selectedId: string | null;
  select: (id: string) => void;
  onRowKeyDown: (id: string, event: KeyboardEvent<HTMLElement>) => void;
}

function rowElement(container: HTMLElement | null, id: string): HTMLElement | null {
  if (container === null) return null;
  for (const row of container.querySelectorAll<HTMLElement>("[data-main-view-row]")) {
    if (row.dataset.mainViewRow === id) return row;
  }
  return null;
}

export function useMainViewListNav({ ids, selectedId, onSelect }: MainViewListNavOptions): MainViewListNav {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedId === null) return;
    rowElement(containerRef.current, selectedId)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const select = useCallback((id: string) => onSelect(id), [onSelect]);

  const onRowKeyDown = useCallback(
    (id: string, event: KeyboardEvent<HTMLElement>) => {
      const action = mainViewListKeyAction(event.key);
      if (action === null) return;
      event.preventDefault();
      if (action.kind === "select") {
        onSelect(id);
        return;
      }
      const next = stepMainViewSelection(ids, id, action.step);
      if (next === null || next === id) return;
      onSelect(next);
      const row = rowElement(containerRef.current, next);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest" });
    },
    [ids, onSelect],
  );

  return { containerRef, selectedId, select, onRowKeyDown };
}

const MainViewListNavContext = createContext<MainViewListNav | null>(null);

export function MainViewListNavProvider({ nav, children }: { nav: MainViewListNav; children: ReactNode }) {
  return <MainViewListNavContext.Provider value={nav}>{children}</MainViewListNavContext.Provider>;
}

export function useMainViewRowNav(): MainViewListNav | null {
  return useContext(MainViewListNavContext);
}
