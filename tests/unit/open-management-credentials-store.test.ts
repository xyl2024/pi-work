import { describe, expect, it, vi } from "vitest";
import {
  createOpenManagementCredentialsStore,
  curlExample,
  type OpenManagementCredentialEntry,
  type OpenManagementCredentialsAdapter,
} from "@/lib/client/open-management-credentials-store";
import { DEFAULT_OPEN_API_EXECUTION_CONFIG, type OpenApiExecutionConfig } from "@/lib/shared/open-api-execution-config";
import { DEFAULT_H5_CONFIG, type H5Config } from "@/lib/shared/h5-config";

const H5_CONFIG: H5Config = {
  ...DEFAULT_H5_CONFIG,
  enabled: true,
  slug: "slug-1",
};

function entry(overrides: Partial<OpenManagementCredentialEntry> = {}): OpenManagementCredentialEntry {
  return {
    enabled: false,
    token: null,
    api: { enabled: false, executionConfig: DEFAULT_OPEN_API_EXECUTION_CONFIG },
    h5: DEFAULT_H5_CONFIG,
    activeH5Sessions: 0,
    session: null,
    ...overrides,
  };
}

function fakeAdapter(overrides: Partial<OpenManagementCredentialsAdapter> = {}): OpenManagementCredentialsAdapter {
  return {
    load: vi.fn(async () => entry()),
    enable: vi.fn(async () =>
      entry({
        enabled: true,
        token: "owk_new",
        api: { enabled: true, executionConfig: DEFAULT_OPEN_API_EXECUTION_CONFIG },
      }),
    ),
    reset: vi.fn(async () =>
      entry({
        enabled: true,
        token: "owk_reset",
        api: { enabled: true, executionConfig: DEFAULT_OPEN_API_EXECUTION_CONFIG },
      }),
    ),
    disable: vi.fn(async () =>
      entry({ enabled: true, api: { enabled: false, executionConfig: DEFAULT_OPEN_API_EXECUTION_CONFIG } }),
    ),
    resetSession: vi.fn(async () => entry()),
    saveConfig: vi.fn(async (_cwd: string, config: OpenApiExecutionConfig) =>
      entry({ api: { enabled: false, executionConfig: config } }),
    ),
    enableH5: vi.fn(async () => entry({ enabled: true, h5: H5_CONFIG })),
    resetH5Slug: vi.fn(async () => entry({ enabled: true, h5: { ...H5_CONFIG, slug: "slug-2" } })),
    disableH5: vi.fn(async () => entry({ enabled: true, h5: { ...H5_CONFIG, enabled: false } })),
    disconnectH5Sessions: vi.fn(async () => entry({ enabled: true, h5: H5_CONFIG })),
    saveH5Config: vi.fn(async (_cwd: string, config: H5Config) => entry({ h5: config })),
    enableAll: vi.fn(async () => entry({ enabled: true })),
    disableAll: vi.fn(async () => entry({ enabled: false })),
    ...overrides,
  };
}

async function ready(adapter: OpenManagementCredentialsAdapter) {
  const store = createOpenManagementCredentialsStore(adapter);
  store.load("/home/me/project");
  await vi.waitFor(() => expect(store.get().phase).toBe("ready"));
  return store;
}

describe("open management credentials store", () => {
  it("loads an entry into ready state with both channels", async () => {
    const store = await ready(fakeAdapter());

    expect(store.get().cwd).toBe("/home/me/project");
    expect(store.get().entry).toEqual(entry());
    expect(store.get().api).toEqual({ enabled: false, executionConfig: DEFAULT_OPEN_API_EXECUTION_CONFIG });
    expect(store.get().h5).toEqual(DEFAULT_H5_CONFIG);
    expect(store.get().activeH5Sessions).toBe(0);
  });

  it("enable lands the returned API channel", async () => {
    const adapter = fakeAdapter();
    const store = await ready(adapter);

    const enable = store.enable();
    expect(store.get().busy).toBe(true);
    await enable;

    expect(adapter.enable).toHaveBeenCalledWith("/home/me/project");
    expect(store.get().busy).toBe(false);
    expect(store.get().api?.enabled).toBe(true);
    expect(store.get().entry?.token).toBe("owk_new");
  });

  it("disable parks the API channel without closing the gate", async () => {
    const store = await ready(fakeAdapter());

    await store.disable();

    expect(store.get().api?.enabled).toBe(false);
    expect(store.get().entry?.enabled).toBe(true);
  });

  it("a failed action surfaces as error state and clears busy", async () => {
    const store = await ready(
      fakeAdapter({
        enable: vi.fn(async () => {
          throw new Error("boom");
        }),
      }),
    );

    await store.enable();

    expect(store.get().phase).toBe("error");
    expect(store.get().busy).toBe(false);
  });

  it("saveConfig lands the returned API config", async () => {
    const adapter = fakeAdapter();
    const store = await ready(adapter);
    const config: OpenApiExecutionConfig = {
      model: { provider: "anthropic", modelId: "claude-x" },
      toolNames: ["read", "bash"],
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
      thinkingLevel: "low",
    };

    await expect(store.saveConfig(config)).resolves.toBe(true);

    expect(adapter.saveConfig).toHaveBeenCalledWith("/home/me/project", config);
    expect(store.get().api?.executionConfig).toEqual(config);
  });

  it("saveConfig clears the copied flag and reports the failure message", async () => {
    const adapter = fakeAdapter();
    const store = await ready(adapter);
    adapter.saveConfig = vi.fn(async () => {
      throw new Error("sandboxPolicy must be { mode, approval }");
    });
    store.markCopied("token");

    await expect(store.saveConfig(DEFAULT_OPEN_API_EXECUTION_CONFIG)).resolves.toBe(false);

    expect(store.get().configError).toContain("sandboxPolicy");
    expect(store.get().copied).toBe("token");
    expect(store.get().phase).toBe("ready");
  });

  it("enableH5 lands the H5 channel with its slug", async () => {
    const adapter = fakeAdapter();
    const store = await ready(adapter);

    await store.enableH5();

    expect(adapter.enableH5).toHaveBeenCalledWith("/home/me/project");
    expect(store.get().h5).toEqual(H5_CONFIG);
    expect(store.get().entry?.enabled).toBe(true);
  });

  it("resetH5Slug swaps the slug", async () => {
    const store = await ready(fakeAdapter());
    await store.enableH5();

    await store.resetH5Slug();

    expect(store.get().h5?.slug).toBe("slug-2");
  });

  it("disableH5 turns the channel off and keeps the slug", async () => {
    const store = await ready(fakeAdapter());

    await store.disableH5();

    expect(store.get().h5?.enabled).toBe(false);
    expect(store.get().h5?.slug).toBe("slug-1");
  });

  it("disconnectH5Sessions lands the entry with no active sessions", async () => {
    const adapter = fakeAdapter();
    const store = await ready(adapter);

    await store.disconnectH5Sessions();

    expect(adapter.disconnectH5Sessions).toHaveBeenCalledWith("/home/me/project");
    expect(store.get().activeH5Sessions).toBe(0);
  });

  it("saveH5Config forwards the draft and lands the returned config", async () => {
    const adapter = fakeAdapter();
    const store = await ready(adapter);
    const config: H5Config = { ...H5_CONFIG, toolNames: ["read"] };

    await expect(store.saveH5Config(config)).resolves.toBe(true);

    expect(adapter.saveH5Config).toHaveBeenCalledWith("/home/me/project", config);
    expect(store.get().h5).toEqual(config);
  });

  it("a failed saveH5Config keeps phase ready and reports the reason", async () => {
    const store = await ready(
      fakeAdapter({
        saveH5Config: vi.fn(async () => {
          throw new Error("toolNames must not be empty");
        }),
      }),
    );

    await expect(store.saveH5Config(DEFAULT_H5_CONFIG)).resolves.toBe(false);

    expect(store.get().phase).toBe("ready");
    expect(store.get().busy).toBe(false);
    expect(store.get().configError).toBe("toolNames must not be empty");
  });

  it("enableAll and disableAll move the total gate", async () => {
    const store = await ready(fakeAdapter());

    await store.enableAll();
    expect(store.get().entry?.enabled).toBe(true);

    await store.disableAll();
    expect(store.get().entry?.enabled).toBe(false);
  });

  it("H5 actions without a cwd are no-ops", async () => {
    const adapter = fakeAdapter();
    const store = createOpenManagementCredentialsStore(adapter);

    await store.enableH5();
    await store.resetH5Slug();
    await store.disableH5();
    await store.disconnectH5Sessions();
    await expect(store.saveH5Config(DEFAULT_H5_CONFIG)).resolves.toBe(false);

    expect(adapter.enableH5).not.toHaveBeenCalled();
    expect(adapter.saveH5Config).not.toHaveBeenCalled();
  });

  it("markCopied tracks the token, example and H5 kinds", async () => {
    const store = await ready(fakeAdapter());

    store.markCopied("h5Link");
    expect(store.get().copied).toBe("h5Link");
    store.markCopied("h5Iframe");
    expect(store.get().copied).toBe("h5Iframe");
  });

  it("notifies subscribers on every state change", async () => {
    const store = createOpenManagementCredentialsStore(fakeAdapter());
    const seen: string[] = [];
    store.subscribe(() => {
      seen.push(`${store.get().phase}:${store.get().busy}`);
    });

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
