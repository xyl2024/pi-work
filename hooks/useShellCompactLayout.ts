"use client";

import { useEffect, useState } from "react";

export function useShellCompactLayout(mediaQuery: string): boolean {
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const list = window.matchMedia(mediaQuery);
    const update = () => setCompact(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [mediaQuery]);

  return compact;
}
