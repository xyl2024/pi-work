import { describe, expect, it, vi } from "vitest";
import {
  createOpenApiCredentialsStore,
  curlExample,
  type OpenApiCredentialsAdapter,
} from "@/lib/client/open-api-credentials-store";
import { DEFAULT_OPEN_API_EXECUTION_CONFIG, type OpenApiExecutionConfig } from "@/lib/shared/open-api-execution-config";

function fakeAdapter(overrides: Partial<OpenApiCredentialsAdapter> = {}): OpenApiCredentialsAdapter {
  return {
    load: vi.fn(async () => ({ enabled: false, token: null, session: null })),
    enable: vi.fn(async () => ({ enabled: true, token: "owk_new", session: null })),
    reset: vi.fn(async () => ({ enabled: true, token: "owk_reset", session: null })),
    disable: vi.fn(async () => ({ enabled: false, token: null, session: null })),
    resetSession: vi.fn(async () => ({ enabled: true, token: "owk_new", session: null })),
    saveConfig: vi.fn(async (_cwd: string, config: OpenApiExecutionConfig) => ({ enabled: false, token: null, executionConfig: config, session: null })),
    ...overrides,
  };
}

describe("open api credentials store", () => {
  it("loads an entry into ready state", async () => {
    const adapter = fakeAdapter();
    const store = createOpenApiCredentialsStore(adapter);
    store.load("/home/me/project");
    expect(store.get().phase).toBe("loading");
    await vi.waitFor(() => {
      expect(store.get().phase).toBe("ready");
    });
    expect(store.get().entry).toEqual({ enabled: false, token: null, session: null });
    expect(store.get().cwd).toBe("/home/me/project");
  });

  it("enable turns busy and lands the returned entry", async () => {
    const adapter = fakeAdapter();
    const store = createOpenApiCredentialsStore(adapter);
    store.load("/home/me/project");
    await vi.waitFor(() => expect(store.get().phase).toBe("ready"));

    const enable = store.enable();
    expect(store.get().busy).toBe(true);
    await enable;
    expect(adapter.enable).toHaveBeenCalledWith("/home/me/project");
    expect(store.get().busy).toBe(false);
    expect(store.get().entry).toEqual({ enabled: true, token: "owk_new", session: null });
  });

  it("resetSession lands the returned entry with fresh session state", async () => {
    const adapter = fakeAdapter();
    const store = createOpenApiCredentialsStore(adapter);
    store.load("/home/me/project");
    await vi.waitFor(() => expect(store.get().phase).toBe("ready"));

    await store.resetSession();
    expect(adapter.resetSession).toHaveBeenCalledWith("/home/me/project");
    expect(store.get().busy).toBe(false);
  });

  it("reset swaps the token and clears the copied flag", async () => {
    const adapter = fakeAdapter();
    const store = createOpenApiCredentialsStore(adapter);
    store.load("/home/me/project");
    await vi.waitFor(() => expect(store.get().phase).toBe("ready"));
    await store.enable();
    store.markCopied("token");
    expect(store.get().copied).toBe("token");

    await store.reset();
    expect(store.get().entry?.token).toBe("owk_reset");
    expect(store.get().copied).toBeNull();
  });

  it("disable parks the entry without a token", async () => {
    const adapter = fakeAdapter();
    const store = createOpenApiCredentialsStore(adapter);
    store.load("/home/me/project");
    await vi.waitFor(() => expect(store.get().phase).toBe("ready"));
    await store.enable();

    await store.disable();
    expect(adapter.disable).toHaveBeenCalledWith("/home/me/project");
    expect(store.get().entry).toEqual({ enabled: false, token: null, session: null });
  });

  it("a failed action surfaces as error state and clears busy", async () => {
    const adapter = fakeAdapter({ enable: vi.fn(async () => { throw new Error("boom"); }) });
    const store = createOpenApiCredentialsStore(adapter);
    store.load("/home/me/project");
    await vi.waitFor(() => expect(store.get().phase).toBe("ready"));

    await store.enable();
    expect(store.get().phase).toBe("error");
    expect(store.get().busy).toBe(false);
  });

  it("saveConfig sends the config and lands the returned entry", async () => {
    const adapter = fakeAdapter();
    const store = createOpenApiCredentialsStore(adapter);
    store.load("/home/me/project");
    await vi.waitFor(() => expect(store.get().phase).toBe("ready"));

    const config: OpenApiExecutionConfig = {
      model: { provider: "anthropic", modelId: "claude-x" },
      toolNames: ["read", "bash"],
      permissionMode: "auto_deny",
      thinkingLevel: "low",
    };
    const save = store.saveConfig(config);
    expect(store.get().busy).toBe(true);
    await save;
    expect(adapter.saveConfig).toHaveBeenCalledWith("/home/me/project", config);
    expect(store.get().busy).toBe(false);
    expect(store.get().entry?.executionConfig).toEqual(config);
  });

  it("saveConfig clears the copied flag and a prior config error", async () => {
    const adapter = fakeAdapter();
    const store = createOpenApiCredentialsStore(adapter);
    store.load("/home/me/project");
    await vi.waitFor(() => expect(store.get().phase).toBe("ready"));
    adapter.saveConfig = vi.fn(async () => {
      throw new Error("thinkingLevel must be one of: off, minimal, low, medium, high, xhigh, max");
    });
    await store.saveConfig(DEFAULT_OPEN_API_EXECUTION_CONFIG);
    expect(store.get().configError).toContain("thinkingLevel");

    adapter.saveConfig = vi.fn(async (_cwd, config) => ({ enabled: false, token: null, executionConfig: config, session: null }));
    store.markCopied("token");
    await store.saveConfig(DEFAULT_OPEN_API_EXECUTION_CONFIG);
    expect(store.get().configError).toBeNull();
    expect(store.get().copied).toBeNull();
  });

  it("saveConfig resolves true on success and false on failure", async () => {
    const adapter = fakeAdapter();
    const store = createOpenApiCredentialsStore(adapter);
    store.load("/home/me/project");
    await vi.waitFor(() => expect(store.get().phase).toBe("ready"));

    await expect(store.saveConfig(DEFAULT_OPEN_API_EXECUTION_CONFIG)).resolves.toBe(true);

    adapter.saveConfig = vi.fn(async () => {
      throw new Error("boom");
    });
    await expect(store.saveConfig(DEFAULT_OPEN_API_EXECUTION_CONFIG)).resolves.toBe(false);
  });

  it("a failed saveConfig keeps phase ready and clears busy", async () => {
    const adapter = fakeAdapter({
      saveConfig: vi.fn(async () => {
        throw new Error("model requires both provider and modelId");
      }),
    });
    const store = createOpenApiCredentialsStore(adapter);
    store.load("/home/me/project");
    await vi.waitFor(() => expect(store.get().phase).toBe("ready"));

    await store.saveConfig(DEFAULT_OPEN_API_EXECUTION_CONFIG);
    expect(store.get().phase).toBe("ready");
    expect(store.get().busy).toBe(false);
    expect(store.get().configError).toBe("model requires both provider and modelId");
  });

  it("saveConfig without a cwd is a no-op", async () => {
    const adapter = fakeAdapter();
    const store = createOpenApiCredentialsStore(adapter);
    await store.saveConfig(DEFAULT_OPEN_API_EXECUTION_CONFIG);
    expect(adapter.saveConfig).not.toHaveBeenCalled();
    expect(store.get().busy).toBe(false);
  });

  it("notifies subscribers on every state change", async () => {
    const adapter = fakeAdapter();
    const store = createOpenApiCredentialsStore(adapter);
    const seen: string[] = [];
    store.subscribe(() => { seen.push(`${store.get().phase}:${store.get().busy}`); });
    store.load("/home/me/project");
    await vi.waitFor(() => expect(store.get().phase).toBe("ready"));
    await store.enable();
    expect(seen).toContain("loading:false");
    expect(seen).toContain("ready:false");
    expect(seen).toContain("ready:true");
  });
});

describe("curlExample", () => {
  it("points at the open prompt endpoint with the given host and token", () => {
    const example = curlExample("http://192.168.1.5:3000", "owk_abc");
    expect(example).toContain("/api/open/prompt");
    expect(example).toContain("http://192.168.1.5:3000/api/open/prompt");
    expect(example).toContain("Bearer owk_abc");
    expect(curlExample("", "owk_abc")).toContain("$PI_WORK_URL/api/open/prompt");
  });
});
