"use client";

import { useEffect, useState } from "react";
import { resolveShellLayoutMode, type ShellLayoutModeInput } from "@/lib/shared/shell-layout";

const COARSE_POINTER_QUERY = "(pointer: coarse)";

function readShellLayoutModeInput(): ShellLayoutModeInput {
  return {
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    coarsePointer: window.matchMedia?.(COARSE_POINTER_QUERY).matches === true,
  };
}

export function readShellNarrowLayout(): boolean {
  if (typeof window === "undefined") return false;
  return resolveShellLayoutMode(readShellLayoutModeInput()) === "narrow";
}

export function useShellNarrowLayout(): boolean {
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const coarsePointer = window.matchMedia?.(COARSE_POINTER_QUERY);
    const update = () => setNarrow(resolveShellLayoutMode(readShellLayoutModeInput()) === "narrow");
    update();
    window.addEventListener("resize", update);
    coarsePointer?.addEventListener("change", update);
    return () => {
      window.removeEventListener("resize", update);
      coarsePointer?.removeEventListener("change", update);
    };
  }, []);

  return narrow;
}
