import { useSyncExternalStore } from "react";
import type { ModelRef } from "@/lib/shared/h5-config";
import { H5_PERMISSION_CARD_TIMEOUT_MS } from "@/lib/shared/h5-limits";
import type { SessionPermissionDecision } from "@/lib/shared/permission-decisions";

export type H5ChatPhase = "idle" | "streaming";

export interface H5ChatStatus {
  running: boolean;
  phase: "streaming" | "permission_gate" | null;
  queuedFollowUps: number;
  sessionId: string | null;
}

export type H5PermissionDecision = SessionPermissionDecision;

export interface H5PendingPermission {
  toolCallId: string;
  command: string;
}

export interface H5ChatAdapter {
  status(instanceId: string): Promise<H5ChatStatus>;
  prompt(instanceId: string, text: string): Promise<void>;
  abort(instanceId: string): Promise<void>;
  setModel(instanceId: string, model: ModelRef): Promise<void>;
  permission(
    instanceId: string,
    toolCallId: string,
    decision: H5PermissionDecision,
  ): Promise<boolean>;
}

export type H5ChatErrorCode = "queue_full" | "send_failed";

export interface H5ChatState {
  phase: H5ChatPhase;
  queuedFollowUps: number;
  sending: boolean;
  error: string | null;
  errorCode: H5ChatErrorCode | null;
  pendingPermission: H5PendingPermission | null;
  permissionTimedOut: boolean;
  ended: boolean;
}

export interface H5ChatStore {
  getState(): H5ChatState;
  setState(patch: Partial<H5ChatState>): void;
  subscribe(listener: () => void): () => void;
  send(text: string): Promise<void>;
  abort(): Promise<void>;
  selectModel(model: ModelRef): Promise<void>;
  applyStatus(status: H5ChatStatus): void;
  applyQueueUpdate(steering: readonly string[], followUp: readonly string[]): void;
  resume(): Promise<H5ChatStatus | null>;
  markEnded(): void;
  requestPermission(request: H5PendingPermission): void;
  resolvePermission(decision: H5PermissionDecision): Promise<void>;
}

const INITIAL_STATE: H5ChatState = {
  phase: "idle",
  queuedFollowUps: 0,
  sending: false,
  error: null,
  errorCode: null,
  pendingPermission: null,
  permissionTimedOut: false,
  ended: false,
};

const CHAT_FAILED = "Send failed";

export class H5RequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "H5RequestError";
  }
}

function errorMessageOf(error: unknown): string {
  if (error instanceof H5RequestError) return error.code;
  if (error instanceof Error && error.message) return error.message;
  return CHAT_FAILED;
}

function errorCodeOf(error: unknown): H5ChatErrorCode {
  if (error instanceof H5RequestError && error.code === "queue_full") return "queue_full";
  return "send_failed";
}

async function responseErrorCode(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error) return body.error;
  } catch {
  }
  return `http_${res.status}`;
}

export function createH5ChatStore(adapter: H5ChatAdapter, instanceId: string): H5ChatStore {
  let state = INITIAL_STATE;
  let permissionTimer: ReturnType<typeof setTimeout> | null = null;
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

  const resume = async (): Promise<H5ChatStatus | null> => {
    try {
      const status = await adapter.status(instanceId);
      applyStatus(status);
      return status;
    } catch {
      return null;
    }
  };

  const send = async (text: string): Promise<void> => {
    if (state.ended) return;
    setState({ sending: true, error: null, errorCode: null });
    try {
      await adapter.prompt(instanceId, text);
      applyStatus(await adapter.status(instanceId));
      setState({ sending: false });
    } catch (error) {
      setState({
        sending: false,
        phase: "idle",
        error: errorMessageOf(error),
        errorCode: errorCodeOf(error),
      });
    }
  };

  const abort = async (): Promise<void> => {
    try {
      await adapter.abort(instanceId);
      applyStatus(await adapter.status(instanceId));
    } catch (error) {
      setState({ error: errorMessageOf(error), errorCode: errorCodeOf(error) });
    }
  };

  const selectModel = async (model: ModelRef): Promise<void> => {
    try {
      await adapter.setModel(instanceId, model);
    } catch (error) {
      setState({ error: errorMessageOf(error), errorCode: errorCodeOf(error) });
    }
  };

  const applyQueueUpdate = (_steering: readonly string[], followUp: readonly string[]): void => {
    setState({ queuedFollowUps: followUp.length });
  };

  const clearPermissionTimer = (): void => {
    if (permissionTimer === null) return;
    clearTimeout(permissionTimer);
    permissionTimer = null;
  };

  const requestPermission = (request: H5PendingPermission): void => {
    clearPermissionTimer();
    setState({ pendingPermission: request, permissionTimedOut: false });
    permissionTimer = setTimeout(() => {
      permissionTimer = null;
      setState({ pendingPermission: null, permissionTimedOut: true });
    }, H5_PERMISSION_CARD_TIMEOUT_MS);
  };

  const resolvePermission = async (decision: H5PermissionDecision): Promise<void> => {
    const pending = state.pendingPermission;
    if (!pending) return;
    clearPermissionTimer();
    try {
      await adapter.permission(instanceId, pending.toolCallId, decision);
      setState({ pendingPermission: null, error: null, errorCode: null });
    } catch (error) {
      setState({ error: errorMessageOf(error), errorCode: errorCodeOf(error) });
    }
  };

  const markEnded = (): void => {
    clearPermissionTimer();
    setState({
      ended: true,
      phase: "idle",
      sending: false,
      queuedFollowUps: 0,
      pendingPermission: null,
      permissionTimedOut: false,
      error: null,
      errorCode: null,
    });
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
    applyQueueUpdate,
    resume,
    markEnded,
    requestPermission,
    resolvePermission,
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
      if (!res.ok) throw new H5RequestError(await responseErrorCode(res), `prompt ${res.status}`);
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
    async permission(instanceId, toolCallId, decision) {
      const res = await fetch(`${base}/permission?instance=${encodeURIComponent(instanceId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ instance: instanceId, toolCallId, decision }),
      });
      if (!res.ok) throw new H5RequestError(await responseErrorCode(res), `permission ${res.status}`);
      const body = (await res.json().catch(() => ({}))) as { resolved?: unknown };
      return body.resolved !== false;
    },
  };
}
