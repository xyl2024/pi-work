import { useSyncExternalStore } from "react";
import type { ModelRef } from "@/lib/shared/h5-config";

export type H5ChatPhase = "idle" | "streaming";

export interface H5ChatStatus {
  running: boolean;
  phase: "streaming" | "permission_gate" | null;
  queuedFollowUps: number;
  sessionId: string | null;
}

export interface H5ChatAdapter {
  status(instanceId: string): Promise<H5ChatStatus>;
  prompt(instanceId: string, text: string): Promise<void>;
  abort(instanceId: string): Promise<void>;
  setModel(instanceId: string, model: ModelRef): Promise<void>;
}

export interface H5ChatState {
  phase: H5ChatPhase;
  queuedFollowUps: number;
  sending: boolean;
  error: string | null;
}

export interface H5ChatStore {
  getState(): H5ChatState;
  setState(patch: Partial<H5ChatState>): void;
  subscribe(listener: () => void): () => void;
  send(text: string): Promise<void>;
  abort(): Promise<void>;
  selectModel(model: ModelRef): Promise<void>;
  applyStatus(status: H5ChatStatus): void;
}

const INITIAL_STATE: H5ChatState = {
  phase: "idle",
  queuedFollowUps: 0,
  sending: false,
  error: null,
};

const CHAT_FAILED = "Send failed";

function errorMessageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return CHAT_FAILED;
}

export function createH5ChatStore(adapter: H5ChatAdapter, instanceId: string): H5ChatStore {
  let state = INITIAL_STATE;
  const listeners = new Set<() => void>();

  const notify = (): void => {
    for (const listener of listeners) listener();
  };

  const setState = (patch: Partial<H5ChatState>): void => {
    state = { ...state, ...patch };
    notify();
  };

  const applyStatus = (status: H5ChatStatus): void => {
    setState({
      phase: status.running ? "streaming" : "idle",
      queuedFollowUps: status.queuedFollowUps,
    });
  };

  const send = async (text: string): Promise<void> => {
    setState({ sending: true, error: null });
    try {
      await adapter.prompt(instanceId, text);
      applyStatus(await adapter.status(instanceId));
      setState({ sending: false });
    } catch (error) {
      setState({ sending: false, phase: "idle", error: errorMessageOf(error) });
    }
  };

  const abort = async (): Promise<void> => {
    try {
      await adapter.abort(instanceId);
      applyStatus(await adapter.status(instanceId));
    } catch (error) {
      setState({ error: errorMessageOf(error) });
    }
  };

  const selectModel = async (model: ModelRef): Promise<void> => {
    try {
      await adapter.setModel(instanceId, model);
    } catch (error) {
      setState({ error: errorMessageOf(error) });
    }
  };

  return {
    getState: () => state,
    setState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send,
    abort,
    selectModel,
    applyStatus,
  };
}

export function useH5ChatState(store: H5ChatStore): H5ChatState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

export function createH5ChatHttpAdapter(slug: string): H5ChatAdapter {
  const base = `/api/h5/${encodeURIComponent(slug)}`;
  return {
    async status(instanceId) {
      const res = await fetch(`${base}/status?instance=${encodeURIComponent(instanceId)}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return (await res.json()) as H5ChatStatus;
    },
    async prompt(instanceId, text) {
      const res = await fetch(`${base}/prompt?instance=${encodeURIComponent(instanceId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: text, instance: instanceId }),
      });
      if (!res.ok) throw new Error(await res.text());
    },
    async abort(instanceId) {
      const res = await fetch(`${base}/abort?instance=${encodeURIComponent(instanceId)}`, {
        method: "POST",
      });
      if (!res.ok) throw new Error(`abort ${res.status}`);
    },
    async setModel(instanceId, model) {
      const res = await fetch(`${base}/model?instance=${encodeURIComponent(instanceId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...model, instance: instanceId }),
      });
      if (!res.ok) throw new Error(`model ${res.status}`);
    },
  };
}
