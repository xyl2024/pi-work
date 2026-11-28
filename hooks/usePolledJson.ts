"use client";

import { useEffect, useState } from "react";

export interface PolledValue<T> {
  value: T | null;
  failed: boolean;
}

export function usePolledJson<T>(url: string | null, intervalMs: number): PolledValue<T> {
  const [state, setState] = useState<PolledValue<T>>({ value: null, failed: false });

  useEffect(() => {
    if (url === null) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as T;
        if (!cancelled) setState({ value: body, failed: false });
      } catch {
        if (!cancelled) setState((previous) => ({ value: previous.value, failed: true }));
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [url, intervalMs]);

  return state;
}
