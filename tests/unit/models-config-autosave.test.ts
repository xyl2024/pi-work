import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", () => ({ useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot() }));

vi.mock("@/lib/client/models-config-io", () => ({
  fetchApiKeyProviders: vi.fn(async () => []),
  fetchOAuthProviders: vi.fn(async () => []),
  fetchModelsConfigPayload: vi.fn(async () => ({ providers: {} })),
  fetchAgentDefaultModel: vi.fn(async () => null),
  putAgentDefaultModel: vi.fn(async () => ({ ok: true })),
  putModelsConfig: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/lib/client/oauth-login-store", () => ({
  hasActiveOAuthLogin: () => false,
  cancelActiveOAuthLogins: () => {},
  subscribeOAuthLogins: () => () => {},
  getOAuthLoginState: () => ({ phase: "idle" }),
}));

import { putModelsConfig } from "@/lib/client/models-config-io";
import {
  addModelsConfigModel,
  applyModelsConfigRawEdit,
  beginModelsConfigRawEdit,
  discardModelsConfigDraft,
  modelsConfigPanel,
  selectModelsConfigDirty,
  updateModelsConfigModel,
  updateModelsConfigProvider,
  updateModelsConfigRawEdit,
} from "@/lib/client/models-config-panel";
import type { ModelsJson } from "@/lib/shared/models-config";

const baseline: ModelsJson = {
  providers: {
    alpha: { api: "openai-completions", models: [{ id: "a-1" }] },
  },
};

function seed(): void {
  modelsConfigPanel.patch({ config: baseline, baseline, providerNames: {}, rawEdit: null, providerRawEdit: null });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(putModelsConfig).mockReset();
  vi.mocked(putModelsConfig).mockResolvedValue({ ok: true });
  modelsConfigPanel.release();
  seed();
});

afterEach(() => {
  discardModelsConfigDraft();
  vi.useRealTimers();
});

describe("models config autosave", () => {
  it("writes an edit after the typing pause without any save button", async () => {
    updateModelsConfigProvider("alpha", { api: "openai-completions", baseUrl: "https://x" });

    await vi.advanceTimersByTimeAsync(799);
    expect(putModelsConfig).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(putModelsConfig).toHaveBeenCalledTimes(1);
    expect(selectModelsConfigDirty(modelsConfigPanel.get())).toBe(false);
    expect(modelsConfigPanel.get().baseline.providers?.alpha).toHaveProperty("baseUrl", "https://x");
  });

  it("collapses a burst of edits into one write", async () => {
    updateModelsConfigProvider("alpha", { api: "openai-completions", baseUrl: "https://a" });
    await vi.advanceTimersByTimeAsync(500);
    updateModelsConfigProvider("alpha", { api: "openai-completions", baseUrl: "https://ab" });
    await vi.advanceTimersByTimeAsync(500);
    expect(putModelsConfig).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(300);
    expect(putModelsConfig).toHaveBeenCalledTimes(1);
    expect(modelsConfigPanel.get().baseline.providers?.alpha).toHaveProperty("baseUrl", "https://ab");
  });

  it("waits for a blocked draft to become valid", async () => {
    addModelsConfigModel("alpha");
    await vi.advanceTimersByTimeAsync(800);
    expect(putModelsConfig).not.toHaveBeenCalled();

    updateModelsConfigModel("alpha", 1, { id: "a-2" });
    await vi.advanceTimersByTimeAsync(800);
    expect(putModelsConfig).toHaveBeenCalledTimes(1);
  });

  it("holds the write while raw JSON is being edited and resumes on apply", async () => {
    beginModelsConfigRawEdit("alpha", 0, JSON.stringify({ id: "a-1" }));
    updateModelsConfigRawEdit(JSON.stringify({ id: "a-1", name: "Alpha One" }));
    await vi.advanceTimersByTimeAsync(800);
    expect(putModelsConfig).not.toHaveBeenCalled();

    applyModelsConfigRawEdit();
    await vi.advanceTimersByTimeAsync(800);
    expect(putModelsConfig).toHaveBeenCalledTimes(1);
    expect(modelsConfigPanel.get().baseline.providers?.alpha?.models?.[0]).toEqual({
      id: "a-1",
      name: "Alpha One",
    });
  });

  it("does not retry a failed write on its own", async () => {
    vi.mocked(putModelsConfig).mockResolvedValueOnce({ ok: false, error: "network down" });
    updateModelsConfigProvider("alpha", { api: "openai-completions", baseUrl: "https://x" });
    await vi.advanceTimersByTimeAsync(800);
    expect(putModelsConfig).toHaveBeenCalledTimes(1);
    expect(modelsConfigPanel.get().saveError).toBe("network down");

    await vi.advanceTimersByTimeAsync(5000);
    expect(putModelsConfig).toHaveBeenCalledTimes(1);
  });
});
