"use client";

import { useSyncExternalStore } from "react";
import type { OpenApiExecutionConfig } from "@/lib/shared/open-api-execution-config";
import type { H5Config } from "@/lib/shared/h5-config";

export type OpenManagementSessionSnapshot = { running: boolean; phase: string | null };

export type OpenManagementApiConfig = {
  enabled: boolean;
  executionConfig: OpenApiExecutionConfig;
};

export type OpenManagementCredentialEntry = {
  enabled: boolean;
  token: string | null;
  api: OpenManagementApiConfig;
  h5: H5Config;
  activeH5Sessions: number;
  session: OpenManagementSessionSnapshot | null;
};

export type OpenManagementCredentialAction =
  | "enable"
  | "reset"
  | "disable"
  | "resetSession"
  | "enableH5"
  | "resetH5Slug"
  | "disableH5"
  | "disconnectH5Sessions";

export type OpenManagementCopiedKind = "token" | "example" | "h5Link" | "h5Iframe";

export interface OpenManagementCredentialsAdapter {
  load(cwd: string): Promise<OpenManagementCredentialEntry>;
  enable(cwd: string): Promise<OpenManagementCredentialEntry>;
  reset(cwd: string): Promise<OpenManagementCredentialEntry>;
  disable(cwd: string): Promise<OpenManagementCredentialEntry>;
  resetSession(cwd: string): Promise<OpenManagementCredentialEntry>;
  saveConfig(cwd: string, config: OpenApiExecutionConfig): Promise<OpenManagementCredentialEntry>;
  enableH5(cwd: string): Promise<OpenManagementCredentialEntry>;
  resetH5Slug(cwd: string): Promise<OpenManagementCredentialEntry>;
  disableH5(cwd: string): Promise<OpenManagementCredentialEntry>;
  disconnectH5Sessions(cwd: string): Promise<OpenManagementCredentialEntry>;
  saveH5Config(cwd: string, config: H5Config): Promise<OpenManagementCredentialEntry>;
}

export interface OpenManagementCredentialsState {
  cwd: string | null;
  phase: "idle" | "loading" | "ready" | "error";
  entry: OpenManagementCredentialEntry | null;
  api: OpenManagementApiConfig | null;
  h5: H5Config | null;
  activeH5Sessions: number;
  busy: boolean;
  copied: OpenManagementCopiedKind | null;
  configError: string | null;
}

export interface OpenManagementCredentialsStore {
  get(): OpenManagementCredentialsState;
  subscribe(listener: () => void): () => void;
  load(cwd: string): void;
  enable(): Promise<void>;
  reset(): Promise<void>;
  disable(): Promise<void>;
  resetSession(): Promise<void>;
  saveConfig(config: OpenApiExecutionConfig): Promise<boolean>;
  enableH5(): Promise<void>;
  resetH5Slug(): Promise<void>;
  disableH5(): Promise<void>;
  disconnectH5Sessions(): Promise<void>;
  saveH5Config(config: H5Config): Promise<boolean>;
  markCopied(kind: OpenManagementCopiedKind): void;
}

const INITIAL: OpenManagementCredentialsState = {
  cwd: null,
  phase: "idle",
  entry: null,
  api: null,
  h5: null,
  activeH5Sessions: 0,
  busy: false,
  copied: null,
  configError: null,
};

function entryPatch(entry: OpenManagementCredentialEntry): Partial<OpenManagementCredentialsState> {
  return {
    entry,
    api: entry.api,
    h5: entry.h5,
    activeH5Sessions: entry.activeH5Sessions,
  };
}

export function createOpenManagementCredentialsStore(
  adapter: OpenManagementCredentialsAdapter,
): OpenManagementCredentialsStore {
  let state: OpenManagementCredentialsState = INITIAL;
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };
  const patch = (partial: Partial<OpenManagementCredentialsState>) => {
    state = { ...state, ...partial };
    emit();
  };
  const run = async (action: OpenManagementCredentialAction, cwd: string): Promise<void> => {
    patch({ busy: true, configError: null });
    try {
      const entry = await adapter[action](cwd);
      patch({ ...entryPatch(entry), busy: false, copied: null });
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
      patch({ cwd, phase: "loading", entry: null, api: null, h5: null, activeH5Sessions: 0, copied: null, configError: null });
      adapter
        .load(cwd)
        .then((entry) => {
          if (state.cwd !== cwd) return;
          patch({ ...entryPatch(entry), phase: "ready" });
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
    enableH5: () => (state.cwd ? run("enableH5", state.cwd) : Promise.resolve()),
    resetH5Slug: () => (state.cwd ? run("resetH5Slug", state.cwd) : Promise.resolve()),
    disableH5: () => (state.cwd ? run("disableH5", state.cwd) : Promise.resolve()),
    disconnectH5Sessions: () =>
      state.cwd ? run("disconnectH5Sessions", state.cwd) : Promise.resolve(),
    async saveConfig(config) {
      const cwd = state.cwd;
      if (!cwd) return false;
      patch({ busy: true, configError: null });
      try {
        const entry = await adapter.saveConfig(cwd, config);
        patch({ ...entryPatch(entry), busy: false, copied: null });
        return true;
      } catch (err) {
        patch({
          busy: false,
          configError: err instanceof Error && err.message ? err.message : "Failed to save config",
        });
        return false;
      }
    },
    async saveH5Config(config) {
      const cwd = state.cwd;
      if (!cwd) return false;
      patch({ busy: true, configError: null });
      try {
        const entry = await adapter.saveH5Config(cwd, config);
        patch({ ...entryPatch(entry), busy: false, copied: null });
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

export function useOpenManagementCredentialsState(
  store: OpenManagementCredentialsStore,
): OpenManagementCredentialsState {
  return useSyncExternalStore(store.subscribe, store.get, () => INITIAL);
}

function requestEntry(
  cwd: string,
  action: OpenManagementCredentialAction | "saveConfig" | "saveH5Config",
  config?: unknown,
): Promise<OpenManagementCredentialEntry> {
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
    return res.json() as Promise<OpenManagementCredentialEntry>;
  });
}

export const openManagementHttpAdapter: OpenManagementCredentialsAdapter = {
  load: async (cwd) => {
    const res = await fetch(`/api/open-api-credential?cwd=${encodeURIComponent(cwd)}`);
    if (!res.ok) throw new Error("credential load failed");
    return res.json() as Promise<OpenManagementCredentialEntry>;
  },
  enable: (cwd) => requestEntry(cwd, "enable"),
  reset: (cwd) => requestEntry(cwd, "reset"),
  disable: (cwd) => requestEntry(cwd, "disable"),
  resetSession: (cwd) => requestEntry(cwd, "resetSession"),
  saveConfig: (cwd, config) => requestEntry(cwd, "saveConfig", config),
  enableH5: (cwd) => requestEntry(cwd, "enableH5"),
  resetH5Slug: (cwd) => requestEntry(cwd, "resetH5Slug"),
  disableH5: (cwd) => requestEntry(cwd, "disableH5"),
  disconnectH5Sessions: (cwd) => requestEntry(cwd, "disconnectH5Sessions"),
  saveH5Config: (cwd, config) => requestEntry(cwd, "saveH5Config", config),
};

export function curlExample(host: string, token: string): string {
  return [
    `curl -sS -X POST "${host || "$PI_WORK_URL"}/api/open/prompt" \\`,
    `  -H "Authorization: Bearer ${token}" \\`,
    `  -H "content-type: application/json" \\`,
    `  -d '{"prompt":"..."}'`,
  ].join("\n");
}
