import { useCallback } from "react";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { EventHandlerRef, TransportRefs } from "./types";

type Translator = (key: string, params?: Record<string, string | number>) => string;

type UseAgentSessionTransportOptions = {
  refs: TransportRefs;
  handleAgentEventRef: EventHandlerRef;
  onConnectCompensate: (sid: string) => Promise<void>;
  onConnectionClosed: () => void;
  assistantSession?: boolean;
  t: Translator;
};

export function useAgentSessionTransport(options: UseAgentSessionTransportOptions) {
  const { refs, handleAgentEventRef, onConnectCompensate, onConnectionClosed, assistantSession = false, t } = options;
  const eventSourceRef = refs.eventSource;
  const eventSourceSessionRef = refs.eventSourceSession;
  const transportGenerationRef = refs.generation;
  const reconnectTimerRef = refs.reconnectTimer;
  const reconnectAttemptRef = refs.reconnectAttempt;
  const disposedRef = refs.disposed;
  const isAgentRunning = refs.isAgentRunning;

  const closeEvents = useCallback(() => {
    transportGenerationRef.current += 1;
    reconnectAttemptRef.current = 0;
    if (reconnectTimerRef.current !== null) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    eventSourceSessionRef.current = null;
    onConnectionClosed();
  }, [
    eventSourceRef,
    eventSourceSessionRef,
    reconnectAttemptRef,
    reconnectTimerRef,
    transportGenerationRef,
    onConnectionClosed,
  ]);

  const connectEvents = useCallback(
    (sid: string, compensate = false) => {
      if (disposedRef.current) return;
      if (eventSourceRef.current && eventSourceSessionRef.current === sid) return;
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
        eventSourceSessionRef.current = null;
      }
      const generation = ++transportGenerationRef.current;
      const es = new EventSource(
        `/api/agent/${encodeURIComponent(sid)}/events${assistantSession ? "?assistant=1" : ""}`,
      );
      eventSourceRef.current = es;
      eventSourceSessionRef.current = sid;
      es.onopen = () => {
        if (eventSourceRef.current !== es || transportGenerationRef.current !== generation) return;
        reconnectAttemptRef.current = 0;
        if (!compensate) return;
        void (async () => {
          await onConnectCompensate(sid);
          if (!isAgentRunning() && eventSourceRef.current === es) closeEvents();
        })();
      };
      es.onmessage = (e) => {
        if (eventSourceRef.current !== es || transportGenerationRef.current !== generation) return;
        try {
          const event = JSON.parse(e.data) as SessionEvent;
          handleAgentEventRef.current?.(event);
        } catch {}
      };
      es.onerror = () => {
        if (eventSourceRef.current !== es || transportGenerationRef.current !== generation) return;
        es.close();
        eventSourceRef.current = null;
        eventSourceSessionRef.current = null;
        if (!isAgentRunning()) return;
        const attempt = reconnectAttemptRef.current++;
        const delay = Math.min(1000 * 2 ** Math.min(attempt, 4), 15000);
        reconnectTimerRef.current = setTimeout(() => {
          reconnectTimerRef.current = null;
          if (isAgentRunning() && transportGenerationRef.current === generation) {
            connectEvents(sid, true);
          }
        }, delay);
      };
    },
    [
      assistantSession,
      isAgentRunning,
      closeEvents,
      disposedRef,
      eventSourceRef,
      eventSourceSessionRef,
      handleAgentEventRef,
      reconnectAttemptRef,
      reconnectTimerRef,
      transportGenerationRef,
      onConnectCompensate,
    ],
  );

  const ensureEventsConnected = useCallback(
    async (sid: string) => {
      connectEvents(sid);
      const startedAt = Date.now();
      await new Promise<void>((resolve, reject) => {
        const check = () => {
          if (disposedRef.current) {
            reject(new Error(t("Failed to connect to session events")));
            return;
          }
          const current = eventSourceRef.current;
          if (current && eventSourceSessionRef.current === sid && current.readyState === EventSource.OPEN) {
            resolve();
            return;
          }
          if (Date.now() - startedAt >= 15_000) {
            reject(new Error(t("Failed to connect to session events")));
            return;
          }
          setTimeout(check, 25);
        };
        check();
      });
    },
    [connectEvents, disposedRef, eventSourceRef, eventSourceSessionRef, t],
  );

  return { closeEvents, connectEvents, ensureEventsConnected };
}
