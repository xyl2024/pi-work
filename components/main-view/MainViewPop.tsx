"use client";

import { createContext, useContext, useEffect, type ReactNode, type RefObject } from "react";

export type MainViewPopHandler = () => boolean;

export type MainViewPopTarget = RefObject<MainViewPopHandler | null>;

const MainViewPopContext = createContext<MainViewPopTarget | null>(null);

export function MainViewPopProvider({
  target,
  children,
}: {
  target: MainViewPopTarget;
  children?: ReactNode;
}) {
  return <MainViewPopContext.Provider value={target}>{children}</MainViewPopContext.Provider>;
}

export function useMainViewPop(handler: MainViewPopHandler): void {
  const target = useContext(MainViewPopContext);
  useEffect(() => {
    if (!target) return;
    target.current = handler;
    return () => {
      if (target.current === handler) target.current = null;
    };
  }, [target, handler]);
}
