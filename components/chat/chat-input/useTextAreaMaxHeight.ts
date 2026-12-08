"use client";

import { useEffect, useState } from "react";
import { useShellNarrowLayout } from "@/hooks/useShellNarrowLayout";
import { resolveTextAreaMaxHeight } from "./metrics";

export function useTextAreaMaxHeight(): number {
  const narrow = useShellNarrowLayout();
  const [viewportHeight, setViewportHeight] = useState(0);

  useEffect(() => {
    const update = () => setViewportHeight(window.innerHeight);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  return resolveTextAreaMaxHeight({ narrow, viewportHeight });
}
