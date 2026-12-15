// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/client/models-config-io", () => ({
  fetchApiKeyProviders: vi.fn(async () => []),
  fetchOAuthProviders: vi.fn(async () => []),
  fetchModelsConfigPayload: vi.fn(async () => ({ providers: {} })),
  putModelsConfig: vi.fn(async () => ({ ok: true })),
  discoverModels: vi.fn(async () => ({ ok: true, models: [] })),
}));

vi.mock("@/lib/client/oauth-login-store", () => ({
  hasActiveOAuthLogin: () => false,
  cancelActiveOAuthLogins: () => {},
  subscribeOAuthLogins: () => () => {},
  getOAuthLoginState: () => ({ phase: "idle" }),
}));

import { I18nProvider } from "@/hooks/useI18n";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import { ToastProvider } from "@/components/ui/Toast";
import { ModelsConfigProviderDetail } from "@/components/panels/models-config/ModelsConfigProviderDetail";
import { modelsConfigPanel, selectModelsConfigProvider } from "@/lib/client/models-config-panel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = { kind: "root" } as const;

let container: HTMLDivElement;
let root: Root;

function buttonWithText(text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll("button")].find((item) => item.textContent?.includes(text)) as
    HTMLButtonElement | undefined;
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  modelsConfigPanel.release();
  modelsConfigPanel.patch({
    config: {
      providers: {
        gw: { api: "openai-completions", baseUrl: "https://gw.example.test/v1", models: [{ id: "kept" }] },
      },
    },
    baseline: { providers: {} },
    providerNames: {},
    oauthProviders: [{ id: "claude", name: "Claude", usesCallbackServer: true, loggedIn: true }],
    apiKeyProviders: [],
    rawEdit: null,
    providerRawEdit: null,
    selected: { name: "gw", kind: "custom" },
  });
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

async function renderDetail(): Promise<void> {
  await act(async () => {
    root.render(
      createElement(
        I18nProvider,
        null,
        createElement(
          ToastProvider,
          null,
          createElement(ConfirmProvider, null, createElement(ModelsConfigProviderDetail)),
        ),
      ),
    );
  });
}

describe("custom provider model discovery entry", () => {
  it("offers the discovery button next to Add model and opens the candidate page", async () => {
    await renderDetail();

    const button = buttonWithText("Fetch available models");
    expect(button).toBeDefined();

    await act(async () => {
      button!.click();
    });

    expect(modelsConfigPanel.pages()).toEqual([ROOT, { kind: "discover", providerName: "gw" }]);
    expect(modelsConfigPanel.get().selected).toEqual({ name: "gw", kind: "custom" });
  });

  it("leaves subscription providers on the model catalog path", async () => {
    selectModelsConfigProvider("claude", "subscription");
    await renderDetail();

    expect(buttonWithText("Fetch available models")).toBeUndefined();
  });
});
