// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/client/models-config-io", () => ({
  fetchApiKeyProviders: vi.fn(async () => []),
  fetchOAuthProviders: vi.fn(async () => []),
  fetchModelsConfigPayload: vi.fn(async () => ({ providers: {} })),
  putModelsConfig: vi.fn(async () => ({ ok: true })),
  discoverModels: vi.fn(),
}));

vi.mock("@/lib/client/oauth-login-store", () => ({
  hasActiveOAuthLogin: () => false,
  cancelActiveOAuthLogins: () => {},
  subscribeOAuthLogins: () => () => {},
  getOAuthLoginState: () => ({ phase: "idle" }),
}));

import { I18nProvider } from "@/hooks/useI18n";
import { discoverModels } from "@/lib/client/models-config-io";
import { ModelsConfigDiscoverPage } from "@/components/panels/models-config/ModelsConfigDiscoverPage";
import { modelsConfigPanel, openModelsConfigDiscover } from "@/lib/client/models-config-panel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROVIDER = "gw";
const ROOT = { kind: "root" } as const;

let container: HTMLDivElement;
let root: Root;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function seedDraft() {
  modelsConfigPanel.patch({
    config: {
      providers: {
        [PROVIDER]: {
          api: "openai-completions",
          baseUrl: "https://gw.example.test/v1",
          apiKey: "sk-test",
          models: [
            { id: "kept", name: "Kept" },
            { id: "local", name: "Local" },
          ],
        },
      },
    },
    baseline: { providers: {} },
    providerNames: {},
    rawEdit: null,
    providerRawEdit: null,
    defaultModel: null,
  });
}

async function renderPage(locale?: "zh"): Promise<void> {
  if (locale) localStorage.setItem("pi-locale", locale);
  else localStorage.removeItem("pi-locale");
  await act(async () => {
    root.render(createElement(I18nProvider, null, createElement(ModelsConfigDiscoverPage, { providerName: PROVIDER })));
  });
  if (locale) await act(async () => {});
}

function rows(): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>("[data-model-id]")];
}

function checkbox(id: string): HTMLInputElement {
  const row = rows().find((item) => item.getAttribute("data-model-id") === id);
  if (!row) throw new Error(`no candidate row for ${id}`);
  return row.querySelector("input") as HTMLInputElement;
}

function buttonStartingWith(prefix: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((item) => item.textContent?.startsWith(prefix));
  if (!found) throw new Error(`no button starting with ${prefix}`);
  return found as HTMLButtonElement;
}

function click(target: Element | null): void {
  act(() => {
    (target as HTMLElement).click();
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  modelsConfigPanel.release();
  vi.mocked(discoverModels).mockReset();
  seedDraft();
  openModelsConfigDiscover(PROVIDER);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

describe("ModelsConfigDiscoverPage", () => {
  it("shows a loading state while the request runs", async () => {
    const pending = deferred<{ ok: true; models: { id: string; name: string }[] }>();
    vi.mocked(discoverModels).mockReturnValue(pending.promise);

    await renderPage();

    expect(container.querySelector("[data-discover-phase]")?.getAttribute("data-discover-phase")).toBe("loading");
    expect(container.querySelector("[role='status']")).not.toBeNull();
  });

  it("lists the discovered models with configured entries checked and new ones unchecked", async () => {
    vi.mocked(discoverModels).mockResolvedValue({
      ok: true,
      models: [
        { id: "fresh", name: "Fresh" },
        { id: "kept", name: "Kept" },
      ],
    });

    await renderPage();

    expect(container.querySelector("[data-discover-phase]")?.getAttribute("data-discover-phase")).toBe("ready");
    expect(rows().map((row) => row.getAttribute("data-model-id"))).toEqual(["fresh", "kept", "local"]);
    expect(rows().map((row) => checkbox(row.getAttribute("data-model-id")!).checked)).toEqual([false, true, true]);
    expect(rows().map((row) => row.getAttribute("data-configured"))).toEqual([null, "true", "true"]);
  });

  it("marks entries the endpoint did not list as local config and names them from the draft", async () => {
    vi.mocked(discoverModels).mockResolvedValue({
      ok: true,
      models: [{ id: "fresh", name: "Fresh" }],
    });

    await renderPage();

    const local = rows().find((row) => row.getAttribute("data-model-id") === "local")!;
    expect(local.getAttribute("data-local")).toBe("true");
    expect(local.textContent).toContain("Local");
    expect(local.textContent).toContain("From local config");
    const remote = rows().find((row) => row.getAttribute("data-model-id") === "fresh")!;
    expect(remote.getAttribute("data-local")).toBeNull();
    expect(remote.textContent).not.toContain("From local config");
  });

  it("locks the default model row so it stays checked and cannot be removed", async () => {
    modelsConfigPanel.patch({ defaultModel: { provider: PROVIDER, modelId: "local" } });
    vi.mocked(discoverModels).mockResolvedValue({
      ok: true,
      models: [
        { id: "fresh", name: "Fresh" },
        { id: "kept", name: "Kept" },
      ],
    });

    await renderPage();

    const lockedRow = rows().find((row) => row.getAttribute("data-model-id") === "local")!;
    expect(lockedRow.getAttribute("data-locked")).toBe("true");
    expect(checkbox("local").checked).toBe(true);
    expect(checkbox("local").disabled).toBe(true);

    click(checkbox("local"));
    click(checkbox("kept"));
    click(buttonStartingWith("Use "));

    expect(modelsConfigPanel.get().config.providers?.[PROVIDER]?.models).toEqual([{ id: "local", name: "Local" }]);
  });

  it("filters the candidates from the search box", async () => {
    vi.mocked(discoverModels).mockResolvedValue({
      ok: true,
      models: [
        { id: "fresh", name: "Fresh" },
        { id: "kept", name: "Kept" },
      ],
    });
    await renderPage();

    const search = container.querySelector("input[type='search']") as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(search, "fres");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(rows().map((row) => row.getAttribute("data-model-id"))).toEqual(["fresh"]);
  });

  it("adds checked candidates after the kept entries and removes unchecked ones", async () => {
    vi.mocked(discoverModels).mockResolvedValue({
      ok: true,
      models: [
        { id: "fresh", name: "Fresh", contextWindow: 1000 },
        { id: "kept", name: "Kept" },
      ],
    });
    await renderPage();

    click(checkbox("fresh"));
    click(checkbox("local"));
    click(buttonStartingWith("Use "));

    expect(modelsConfigPanel.pages()).toEqual([ROOT]);
    expect(modelsConfigPanel.get().config.providers?.[PROVIDER]?.models).toEqual([
      { id: "kept", name: "Kept" },
      { id: "fresh", name: "Fresh", contextWindow: 1000 },
    ]);
  });

  it("shows the failure message and lets the user retry", async () => {
    vi.mocked(discoverModels).mockResolvedValue({
      ok: false,
      problem: { code: "keyRejected", params: { status: "401" } },
    });

    await renderPage();

    expect(container.querySelector("[data-discover-phase]")?.getAttribute("data-discover-phase")).toBe("error");
    expect(container.textContent).toContain("Check the API Key");
    expect(buttonStartingWith("Back")).toBeDefined();
    expect(rows()).toEqual([]);

    vi.mocked(discoverModels).mockResolvedValue({ ok: true, models: [{ id: "fresh", name: "Fresh" }] });
    click(buttonStartingWith("Retry"));
    await act(async () => {});

    expect(container.querySelector("[data-discover-phase]")?.getAttribute("data-discover-phase")).toBe("ready");
    expect(rows().map((row) => row.getAttribute("data-model-id"))).toContain("fresh");
  });

  it("shows the failure message in chinese and still points at manual entry", async () => {
    vi.mocked(discoverModels).mockResolvedValue({ ok: false, problem: { code: "notJson" } });

    await renderPage("zh");

    expect(container.textContent).toContain("端点返回的不是 JSON，请手动填写模型 ID。");
    expect(container.textContent).toContain("重试");
  });

  it("lets the user clear the search when nothing matches", async () => {
    vi.mocked(discoverModels).mockResolvedValue({
      ok: true,
      models: [
        { id: "fresh", name: "Fresh" },
        { id: "kept", name: "Kept" },
      ],
    });
    await renderPage();

    const search = container.querySelector("input[type='search']") as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(search, "nothing-matches");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(rows()).toEqual([]);
    expect(container.textContent).toContain("No matching models");
    click(buttonStartingWith("Clear search"));

    expect(rows().map((row) => row.getAttribute("data-model-id"))).toEqual(["fresh", "kept", "local"]);
  });

  it("separates an empty endpoint list from a filtered-out search", async () => {
    modelsConfigPanel.patch({
      config: {
        providers: {
          [PROVIDER]: { api: "openai-completions", baseUrl: "https://gw.example.test/v1", apiKey: "sk-test" },
        },
      },
    });
    vi.mocked(discoverModels).mockResolvedValue({ ok: true, models: [] });
    await renderPage();

    expect(container.textContent).toContain("No available models");
    expect([...container.querySelectorAll("button")].some((item) => item.textContent === "Clear search")).toBe(false);
  });

  it("keeps confirm disabled until the selection differs from the draft", async () => {
    vi.mocked(discoverModels).mockResolvedValue({
      ok: true,
      models: [
        { id: "fresh", name: "Fresh" },
        { id: "kept", name: "Kept" },
      ],
    });
    await renderPage();

    expect(buttonStartingWith("Use ").disabled).toBe(true);
    click(checkbox("fresh"));
    expect(buttonStartingWith("Use ").disabled).toBe(false);
  });

  it("allows confirming when every configured model is unchecked", async () => {
    vi.mocked(discoverModels).mockResolvedValue({ ok: true, models: [] });
    await renderPage();

    click(checkbox("kept"));
    click(checkbox("local"));
    expect(buttonStartingWith("Use 0 models").disabled).toBe(false);

    click(buttonStartingWith("Use 0 models"));

    expect(modelsConfigPanel.pages()).toEqual([ROOT]);
    expect(modelsConfigPanel.get().config.providers?.[PROVIDER]?.models).toBeUndefined();
  });

  it("sends the draft endpoint values and stays put until confirmed", async () => {
    vi.mocked(discoverModels).mockResolvedValue({ ok: true, models: [] });
    await renderPage();

    expect(vi.mocked(discoverModels)).toHaveBeenCalledWith({
      api: "openai-completions",
      baseUrl: "https://gw.example.test/v1",
      apiKey: "sk-test",
    });
    expect(modelsConfigPanel.pages()).toEqual([ROOT, { kind: "discover", providerName: PROVIDER }]);
    expect(modelsConfigPanel.get().config.providers?.[PROVIDER]?.models?.map((model) => model.id)).toEqual([
      "kept",
      "local",
    ]);
  });
});
