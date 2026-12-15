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
import { ToastProvider } from "@/components/ui/Toast";
import { discoverModels } from "@/lib/client/models-config-io";
import { ModelsConfigDiscoverPage } from "@/components/panels/models-config/ModelsConfigDiscoverPage";
import { ModelsConfigProviderFormPage } from "@/components/panels/models-config/ModelsConfigProviderFormPage";
import {
  modelsConfigPanel,
  openModelsConfigProviderForm,
  useModelsConfigPanel,
} from "@/lib/client/models-config-panel";
import type { ProviderEntry } from "@/lib/shared/models-config";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROVIDER = "new-provider";
const ROOT = { kind: "root" } as const;
const PROVIDER_PAGE = { kind: "provider", name: PROVIDER } as const;
const ENDPOINT = {
  api: "openai-completions",
  baseUrl: "https://gw.example.test/v1",
  apiKey: "sk-typed",
};

let container: HTMLDivElement;
let root: Root;

function PageStack() {
  const { pages } = useModelsConfigPanel();
  const page = pages[pages.length - 1];
  if (page.kind === "discover") return createElement(ModelsConfigDiscoverPage, { providerName: page.providerName });
  if (page.kind === "provider") return createElement(ModelsConfigProviderFormPage, { key: page.name, name: page.name });
  return null;
}

function seedDraft(provider: ProviderEntry) {
  modelsConfigPanel.patch({
    config: { providers: { [PROVIDER]: provider } },
    baseline: { providers: {} },
    providerNames: {},
    rawEdit: null,
    providerRawEdit: null,
  });
  openModelsConfigProviderForm(PROVIDER);
}

async function renderForm(provider: ProviderEntry = ENDPOINT): Promise<void> {
  seedDraft(provider);
  await act(async () => {
    root.render(createElement(I18nProvider, null, createElement(ToastProvider, null, createElement(PageStack))));
  });
}

function buttonWithText(text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll("button")].find((item) => item.textContent?.includes(text)) as
    HTMLButtonElement | undefined;
}

async function click(target: Element): Promise<void> {
  await act(async () => {
    (target as HTMLElement).click();
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  modelsConfigPanel.release();
  vi.mocked(discoverModels).mockReset();
  vi.mocked(discoverModels).mockResolvedValue({ ok: true, models: [] });
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

describe("provider form page discovery entry", () => {
  it("probes the draft endpoint without saving it first", async () => {
    await renderForm();

    await click(buttonWithText("Fetch available models")!);

    expect(vi.mocked(discoverModels)).toHaveBeenCalledWith(ENDPOINT);
    expect(modelsConfigPanel.pages()).toEqual([ROOT, PROVIDER_PAGE, { kind: "discover", providerName: PROVIDER }]);
  });

  it("asks for the base url and api format instead of sending a request", async () => {
    for (const [provider, message] of [
      [{ api: "openai-completions", apiKey: "sk-typed" }, "Base URL and API format are required"],
      [{ baseUrl: "https://gw.example.test/v1", apiKey: "sk-typed" }, "Base URL and API format are required"],
      [{ apiKey: "sk-typed" }, "Base URL and API format are required"],
    ] as const) {
      await renderForm(provider);
      await click(buttonWithText("Fetch available models")!);

      expect(vi.mocked(discoverModels)).not.toHaveBeenCalled();
      expect(modelsConfigPanel.pages()).toEqual([ROOT, PROVIDER_PAGE]);
      expect(container.textContent).toContain(message);
      act(() => root.unmount());
      root = createRoot(container);
    }
  });

  it("reports an empty api key without sending a request", async () => {
    await renderForm({ api: "openai-completions", baseUrl: "https://gw.example.test/v1" });

    await click(buttonWithText("Fetch available models")!);

    expect(vi.mocked(discoverModels)).not.toHaveBeenCalled();
    expect(modelsConfigPanel.pages()).toEqual([ROOT, PROVIDER_PAGE]);
    expect(container.textContent).toContain("API key is empty");
  });

  it("names an unsupported api format without sending a request", async () => {
    await renderForm({ api: "azure", baseUrl: "https://gw.example.test/v1", apiKey: "sk-typed" });

    await click(buttonWithText("Fetch available models")!);

    expect(vi.mocked(discoverModels)).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Unsupported API format: azure");
  });

  it("shows the preflight reason in chinese", async () => {
    localStorage.setItem("pi-locale", "zh");
    await renderForm({ api: "openai-completions", apiKey: "sk-typed" });
    await act(async () => {});

    await click(buttonWithText("获取可用模型")!);

    expect(vi.mocked(discoverModels)).not.toHaveBeenCalled();
    expect(container.textContent).toContain("请先填写基础 URL 和 API 格式");
    localStorage.removeItem("pi-locale");
  });

  it("returns to the form with every draft value intact after a failed probe", async () => {
    vi.mocked(discoverModels).mockResolvedValue({
      ok: false,
      problem: { code: "keyRejected", params: { status: "401" } },
    });
    await renderForm();

    await click(buttonWithText("Fetch available models")!);
    expect(container.textContent).toContain("Check the API Key");
    await click(buttonWithText("Back")!);

    expect(modelsConfigPanel.pages()).toEqual([ROOT, PROVIDER_PAGE]);
    const baseUrlInput = container.querySelector("input[placeholder='https://api.example.com/v1']") as HTMLInputElement;
    const apiKeyInput = container.querySelector("input[type='password']") as HTMLInputElement;
    expect(baseUrlInput.value).toBe(ENDPOINT.baseUrl);
    expect(apiKeyInput.value).toBe(ENDPOINT.apiKey);
    expect(modelsConfigPanel.get().config.providers?.[PROVIDER]).toEqual(ENDPOINT);
  });
});
