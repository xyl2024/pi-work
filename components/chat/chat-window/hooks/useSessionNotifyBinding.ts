"use client";

import { useEffect, useRef, useState } from "react";
import { decideSessionNotifySave } from "@/lib/shared/session-notify-binding";
import type { ToastInput } from "@/components/ui/Toast";

export interface UseSessionNotifyBindingOptions {
  currentSessionId: string | null;
  isActive: boolean;
  showToast: (input: ToastInput) => void;
  t: (key: string) => string;
}

export interface UseSessionNotifyBindingResult {
  pickedChannelId: string | null;
  setPickedChannelId: (channelId: string | null) => void;
}

export function useSessionNotifyBinding({
  currentSessionId,
  isActive,
  showToast,
  t,
}: UseSessionNotifyBindingOptions): UseSessionNotifyBindingResult {
  const [pickedChannelId, setPickedChannelId] = useState<string | null>(null);
  const savedSessionIdRef = useRef<string | null>(null);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;

  useEffect(() => {
    const save = decideSessionNotifySave({
      currentSessionId,
      pickedChannelId,
      savedSessionId: savedSessionIdRef.current,
    });
    if (save.kind !== "persist") return;
    savedSessionIdRef.current = save.sessionId;
    void (async () => {
      try {
        const res = await fetch(`/api/sessions/${encodeURIComponent(save.sessionId)}/notify`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channelId: save.channelId }),
        });
        if (!res.ok && isActiveRef.current) {
          showToast({ kind: "error", message: t("Failed to set notification channel") });
        }
      } catch {
        if (isActiveRef.current) {
          showToast({ kind: "error", message: t("Failed to set notification channel") });
        }
      }
    })();
  }, [currentSessionId, pickedChannelId, showToast, t]);

  return { pickedChannelId, setPickedChannelId };
}
