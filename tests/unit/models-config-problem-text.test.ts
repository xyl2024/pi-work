import { describe, expect, it } from "vitest";
import { discoverProblemText, modelsConfigProblemText } from "@/lib/client/models-config-problem-text";
import { EN_TRANSLATIONS, ZH_TRANSLATIONS } from "@/lib/shared/i18n-dict";
import { missingModelIdProblem, modelsConfigProblem, modelsConfigProblemAt } from "@/lib/shared/models-config-draft";

function translate(key: string, params?: Record<string, string | number>): string {
  if (!params) return key;
  return key.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ""));
}

function translator(dict: Record<string, string>) {
  return (key: string, params?: Record<string, string | number>): string => {
    const template = dict[key] ?? key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
  };
}

describe("models config problem text", () => {
  it("names the provider when its display name is blank", () => {
    const problem = modelsConfigProblemAt("provider-name", "Provider name cannot be empty", {
      providerName: "alpha",
      index: null,
    });

    expect(modelsConfigProblemText(problem, translate)).toBe('Provider "alpha" has an empty name');
  });

  it("names the provider whose display name collides", () => {
    const problem = modelsConfigProblemAt("provider-name-conflict", "Name already exists", {
      providerName: "beta",
      index: null,
    });

    expect(modelsConfigProblemText(problem, translate)).toBe('Another provider already uses the name "beta"');
  });

  it("names the provider holding the model without an id", () => {
    const problem = missingModelIdProblem({
      providers: { alpha: { api: "openai-completions", models: [{ id: "" }] } },
    });

    expect(modelsConfigProblemText(problem, translate)).toBe('Provider "alpha" has a model without an ID');
  });

  it("names the provider whose raw JSON is not an object", () => {
    const problem = modelsConfigProblem("[1, 2]", "alpha");

    expect(modelsConfigProblemText(problem, translate)).toBe('Provider "alpha" raw JSON must be an object');
  });

  it("names the provider holding the raw JSON syntax error", () => {
    const problem = modelsConfigProblem("{", "alpha");

    expect(modelsConfigProblemText(problem, translate)).toContain('Provider "alpha" raw JSON is invalid: ');
  });

  it("falls back to the location when no display name is given", () => {
    const problem = modelsConfigProblemAt("empty-model-id", "Model ID cannot be empty", {
      providerName: "gamma",
      index: 0,
    });

    expect(modelsConfigProblemText(problem, translate)).toContain('"gamma"');
  });
});

describe("discover problem text", () => {
  const zh = translator(ZH_TRANSLATIONS as Record<string, string>);
  const en = translator(EN_TRANSLATIONS as Record<string, string>);

  it("translates the key rejection in both languages", () => {
    const problem = { code: "keyRejected", params: { status: "401" } } as const;
    expect(discoverProblemText(problem, zh)).toBe("端点拒绝了 API 密钥（HTTP 401）。请检查 API Key。");
    expect(discoverProblemText(problem, en)).toBe("The endpoint rejected the API key (HTTP 401). Check the API Key.");
  });

  it("translates the manual entry hints in both languages", () => {
    expect(discoverProblemText({ code: "notJson" }, zh)).toBe("端点返回的不是 JSON，请手动填写模型 ID。");
    expect(discoverProblemText({ code: "noModels" }, zh)).toBe("端点没有列出任何模型，请手动填写模型 ID。");
    expect(discoverProblemText({ code: "notJson" }, en)).toBe(
      "The endpoint did not return JSON. Enter model IDs manually instead.",
    );
  });

  it("names the missing environment variable", () => {
    const problem = { code: "missingEnvVar", params: { name: "MY_KEY" } } as const;
    expect(discoverProblemText(problem, zh)).toBe("环境变量 MY_KEY 未设置");
    expect(discoverProblemText(problem, en)).toBe("Environment variable MY_KEY is not set");
  });
});
