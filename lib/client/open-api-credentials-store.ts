"use client";

import { useSyncExternalStore } from "react";

export type OpenApiCredentialEntry = { enabled: boolean; token: string | null };

export type OpenApiCredentialAction = "enable" | "reset" | "disable";

export interface OpenApiCredentialsAdapter {
  load(cwd: string): Promise<OpenApiCredentialEntry>;
  enable(cwd: string): Promise<OpenApiCredentialEntry>;
  reset(cwd: string): Promise<OpenApiCredentialEntry>;
  disable(cwd: string): Promise<OpenApiCredentialEntry>;
}

export interface OpenApiCredentialsState {
  cwd: string | null;
  phase: "idle" | "loading" | "ready" | "error";
  entry: OpenApiCredentialEntry | null;
  busy: boolean;
  copied: null | "token" | "example";
}

export interface OpenApiCredentialsStore {
  get(): OpenApiCredentialsState;
  subscribe(listener: () => void): () => void;
  load(cwd: string): void;
  enable(): Promise<void>;
  reset(): Promise<void>;
  disable(): Promise<void>;
  markCopied(kind: "token" | "example"): void;
}

const INITIAL: OpenApiCredentialsState = {
  cwd: null,
  phase: "idle",
  entry: null,
  busy: false,
  copied: null,
};

export function createOpenApiCredentialsStore(
  adapter: OpenApiCredentialsAdapter,
): OpenApiCredentialsStore {
  let state: OpenApiCredentialsState = INITIAL;
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };
  const patch = (partial: Partial<OpenApiCredentialsState>) => {
    state = { ...state, ...partial };
    emit();
  };
  const run = async (
    action: OpenApiCredentialAction,
    cwd: string,
  ): Promise<void> => {
    patch({ busy: true });
    try {
      const entry = await adapter[action](cwd);
      patch({ entry, busy: false, copied: null });
    } catch {
      patch({ phase: "error", busy: false });
    }
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load(cwd) {
      patch({ cwd, phase: "loading", entry: null, copied: null });
      adapter
        .load(cwd)
        .then((entry) => {
          if (state.cwd !== cwd) return;
          patch({ phase: "ready", entry });
        })
        .catch(() => {
          if (state.cwd !== cwd) return;
          patch({ phase: "error" });
        });
    },
    enable: () => (state.cwd ? run("enable", state.cwd) : Promise.resolve()),
    reset: () => (state.cwd ? run("reset", state.cwd) : Promise.resolve()),
    disable: () => (state.cwd ? run("disable", state.cwd) : Promise.resolve()),
    markCopied(kind) {
      patch({ copied: kind });
    },
  };
}

export function useOpenApiCredentialsState(
  store: OpenApiCredentialsStore,
): OpenApiCredentialsState {
  return useSyncExternalStore(store.subscribe, store.get, () => INITIAL);
}

function requestEntry(cwd: string, action: OpenApiCredentialAction): Promise<OpenApiCredentialEntry> {
  return fetch("/api/open-api-credential", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cwd, action }),
  }).then((res) => {
    if (!res.ok) throw new Error(`credential ${action} failed`);
    return res.json() as Promise<OpenApiCredentialEntry>;
  });
}

export const openApiHttpAdapter: OpenApiCredentialsAdapter = {
  load: async (cwd) => {
    const res = await fetch(`/api/open-api-credential?cwd=${encodeURIComponent(cwd)}`);
    if (!res.ok) throw new Error("credential load failed");
    return res.json() as Promise<OpenApiCredentialEntry>;
  },
  enable: (cwd) => requestEntry(cwd, "enable"),
  reset: (cwd) => requestEntry(cwd, "reset"),
  disable: (cwd) => requestEntry(cwd, "disable"),
};

export function curlExample(): string {
  return [
    `curl -sS -X POST "$PI_WORK_URL/api/open/prompt" \\`,
    `  -H "Authorization: Bearer <token>" \\`,
    `  -H "content-type: application/json" \\`,
    `  -d '{"prompt":"..."}'`,
  ].join("\n");
}
