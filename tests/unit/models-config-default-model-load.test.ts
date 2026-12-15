import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/client/models-config-io", () => ({
  fetchApiKeyProviders: vi.fn(async () => []),
  fetchOAuthProviders: vi.fn(async () => []),
  fetchModelsConfigPayload: vi.fn(async () => ({ providers: {} })),
  fetchAgentDefaultModel: vi.fn(),
  putModelsConfig: vi.fn(async () => ({ ok: true })),
  putAgentDefaultModel: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/lib/client/oauth-login-store", () => ({
  hasActiveOAuthLogin: () => false,
  cancelActiveOAuthLogins: () => {},
  subscribeOAuthLogins: () => () => {},
  getOAuthLoginState: () => ({ phase: "idle" }),
}));

import { fetchAgentDefaultModel } from "@/lib/client/models-config-io";
import { modelsConfigPanel } from "@/lib/client/models-config-panel";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  modelsConfigPanel.release();
  vi.mocked(fetchAgentDefaultModel).mockReset();
});

describe("models config panel load", () => {
  it("waits for the default model before the panel becomes loaded", async () => {
    const pending = deferred<{ provider: string; modelId: string } | null>();
    vi.mocked(fetchAgentDefaultModel).mockReturnValue(pending.promise);

    modelsConfigPanel.open();
    await flush();

    expect(modelsConfigPanel.get().loaded).toBe(false);
    expect(modelsConfigPanel.get().defaultModel).toBeNull();

    pending.resolve({ provider: "gw", modelId: "m1" });
    await flush();

    expect(modelsConfigPanel.get().loaded).toBe(true);
    expect(modelsConfigPanel.get().defaultModel).toEqual({ provider: "gw", modelId: "m1" });
  });
});
