import { describe, expect, it, vi } from "vitest";
import {
  createOpenApiCredentialsStore,
  curlExample,
  type OpenApiCredentialsAdapter,
} from "@/lib/client/open-api-credentials-store";

function fakeAdapter(overrides: Partial<OpenApiCredentialsAdapter> = {}): OpenApiCredentialsAdapter {
  return {
    load: vi.fn(async () => ({ enabled: false, token: null })),
    enable: vi.fn(async () => ({ enabled: true, token: "owk_new" })),
    reset: vi.fn(async () => ({ enabled: true, token: "owk_reset" })),
    disable: vi.fn(async () => ({ enabled: false, token: null })),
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
    expect(store.get().entry).toEqual({ enabled: false, token: null });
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
    expect(store.get().entry).toEqual({ enabled: true, token: "owk_new" });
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
    expect(store.get().entry).toEqual({ enabled: false, token: null });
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
  it("points at the open prompt endpoint with a token placeholder", () => {
    const example = curlExample();
    expect(example).toContain("/api/open/prompt");
    expect(example).toContain("Bearer <token>");
    expect(example).not.toMatch(/owk_/);
  });
});
