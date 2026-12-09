"use client";

import { useEffect, useState } from "react";
import { H5_NARROW_MEDIA } from "@/lib/shared/h5-shell-layout";

export function useH5NarrowLayout(): boolean {
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const query = window.matchMedia?.(H5_NARROW_MEDIA);
    if (!query) return;
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => {
      query.removeEventListener("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return narrow;
}
