import { beforeEach, describe, expect, it, vi } from "vitest";

const loadState = vi.hoisted(() => ({
  providers: {} as Record<string, { api: string; models?: { id: string }[] }>,
  oauth: [] as { id: string; name: string; loggedIn: boolean }[],
  apiKey: [] as { id: string; displayName: string; configured: boolean; modelCount: number }[],
}));

vi.mock("@/lib/client/models-config-io", () => ({
  fetchApiKeyProviders: vi.fn(async () => loadState.apiKey),
  fetchOAuthProviders: vi.fn(async () => loadState.oauth),
  fetchModelsConfigPayload: vi.fn(async () => ({ providers: loadState.providers })),
  fetchAgentDefaultModel: vi.fn(async () => null),
  putModelsConfig: vi.fn(async () => ({ ok: true })),
  putAgentDefaultModel: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/lib/client/oauth-login-store", () => ({
  hasActiveOAuthLogin: () => false,
  cancelActiveOAuthLogins: () => {},
  subscribeOAuthLogins: () => () => {},
  getOAuthLoginState: () => ({ phase: "idle" }),
}));

vi.mock("react", () => ({ useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot() }));

import { modelsConfigPanel } from "@/lib/client/models-config-panel";

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function enterPanel(): Promise<void> {
  modelsConfigPanel.open();
  await flush();
}

beforeEach(() => {
  modelsConfigPanel.release();
  loadState.providers = {};
  loadState.oauth = [];
  loadState.apiKey = [];
});

describe("entering the models config panel", () => {
  it("selects the first custom provider by list order", async () => {
    loadState.providers = {
      zeta: { api: "openai-completions" },
      alpha: { api: "openai-completions" },
    };

    await enterPanel();

    expect(modelsConfigPanel.get().selected).toEqual({ name: "alpha", kind: "custom" });
  });

  it("prefers the first section of the provider list", async () => {
    loadState.oauth = [{ id: "openai", name: "OpenAI", loggedIn: true }];
    loadState.apiKey = [{ id: "anthropic", displayName: "Anthropic", configured: true, modelCount: 2 }];
    loadState.providers = { custom: { api: "openai-completions" } };

    await enterPanel();

    expect(modelsConfigPanel.get().selected).toEqual({ name: "openai", kind: "subscription" });
  });

  it("picks a configured api key provider over custom providers", async () => {
    loadState.oauth = [{ id: "openai", name: "OpenAI", loggedIn: false }];
    loadState.apiKey = [{ id: "anthropic", displayName: "Anthropic", configured: true, modelCount: 2 }];
    loadState.providers = { custom: { api: "openai-completions" } };

    await enterPanel();

    expect(modelsConfigPanel.get().selected).toEqual({ name: "anthropic", kind: "apiKey" });
  });

  it("leaves the selection empty when there is no provider", async () => {
    await enterPanel();

    expect(modelsConfigPanel.get().selected).toBeNull();
  });

  it("keeps an existing selection", async () => {
    loadState.providers = {
      alpha: { api: "openai-completions" },
      beta: { api: "openai-completions" },
    };
    modelsConfigPanel.patch({ selected: { name: "beta", kind: "custom" } });

    await enterPanel();

    expect(modelsConfigPanel.get().selected).toEqual({ name: "beta", kind: "custom" });
  });
});
