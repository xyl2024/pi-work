"use client";

import { useSyncExternalStore } from "react";
import type { OpenApiExecutionConfig } from "@/lib/shared/open-api-execution-config";

export type OpenApiSessionSnapshot = { running: boolean; phase: string | null };

export type OpenApiCredentialEntry = {
  enabled: boolean;
  token: string | null;
  executionConfig?: OpenApiExecutionConfig;
  session: OpenApiSessionSnapshot | null;
};

export type OpenApiCredentialAction = "enable" | "reset" | "disable" | "resetSession";

export interface OpenApiCredentialsAdapter {
  load(cwd: string): Promise<OpenApiCredentialEntry>;
  enable(cwd: string): Promise<OpenApiCredentialEntry>;
  reset(cwd: string): Promise<OpenApiCredentialEntry>;
  disable(cwd: string): Promise<OpenApiCredentialEntry>;
  resetSession(cwd: string): Promise<OpenApiCredentialEntry>;
  saveConfig(cwd: string, config: OpenApiExecutionConfig): Promise<OpenApiCredentialEntry>;
}

export interface OpenApiCredentialsState {
  cwd: string | null;
  phase: "idle" | "loading" | "ready" | "error";
  entry: OpenApiCredentialEntry | null;
  busy: boolean;
  copied: null | "token" | "example";
  configError: string | null;
}

export interface OpenApiCredentialsStore {
  get(): OpenApiCredentialsState;
  subscribe(listener: () => void): () => void;
  load(cwd: string): void;
  enable(): Promise<void>;
  reset(): Promise<void>;
  disable(): Promise<void>;
  resetSession(): Promise<void>;
  saveConfig(config: OpenApiExecutionConfig): Promise<boolean>;
  markCopied(kind: "token" | "example"): void;
}

const INITIAL: OpenApiCredentialsState = {
  cwd: null,
  phase: "idle",
  entry: null,
  busy: false,
  copied: null,
  configError: null,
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
    patch({ busy: true, configError: null });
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
      patch({ cwd, phase: "loading", entry: null, copied: null, configError: null });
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
    resetSession: () => (state.cwd ? run("resetSession", state.cwd) : Promise.resolve()),
    async saveConfig(config) {
      const cwd = state.cwd;
      if (!cwd) return false;
      patch({ busy: true, configError: null });
      try {
        const entry = await adapter.saveConfig(cwd, config);
        patch({ entry, busy: false, copied: null });
        return true;
      } catch (err) {
        patch({
          busy: false,
          configError: err instanceof Error && err.message ? err.message : "Failed to save config",
        });
        return false;
      }
    },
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

function requestEntry(
  cwd: string,
  action: OpenApiCredentialAction | "saveConfig",
  config?: unknown,
): Promise<OpenApiCredentialEntry> {
  return fetch("/api/open-api-credential", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cwd, action, config }),
  }).then(async (res) => {
    if (!res.ok) {
      let message = "";
      try {
        const body = (await res.json()) as { error?: unknown };
        if (typeof body.error === "string") message = body.error;
      } catch {
      }
      throw new Error(message);
    }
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
  resetSession: (cwd) => requestEntry(cwd, "resetSession"),
  saveConfig: (cwd, config) => requestEntry(cwd, "saveConfig", config),
};

export function curlExample(host: string, token: string): string {
  return [
    `curl -sS -X POST "${host || "$PI_WORK_URL"}/api/open/prompt" \\`,
    `  -H "Authorization: Bearer ${token}" \\`,
    `  -H "content-type: application/json" \\`,
    `  -d '{"prompt":"..."}'`,
  ].join("\n");
}
