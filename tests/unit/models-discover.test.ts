import { describe, expect, it } from "vitest";
import {
  discoverCandidates,
  discoverEndpoint,
  discoverPreflight,
  discoverProblemMessage,
  isModelApiFormat,
  parseDiscoveredModels,
  withDiscoveredSelection,
} from "@/lib/shared/models-discover";
import type { DiscoveredModel } from "@/lib/shared/models-discover";
import type { ModelEntry } from "@/lib/shared/models-config";

describe("discover endpoint mapping", () => {
  it("lists openai compatible models under the deployment path", () => {
    expect(discoverEndpoint("openai-completions", "https://gw.example.com/openai/v1/", "sk-1")).toEqual({
      url: "https://gw.example.com/openai/v1/models",
      headers: { accept: "application/json", authorization: "Bearer sk-1" },
    });
  });

  it("lists openai responses models with the same url and bearer auth", () => {
    expect(discoverEndpoint("openai-responses", "https://gw.example.com/openai/v1", "sk-2")).toEqual({
      url: "https://gw.example.com/openai/v1/models",
      headers: { accept: "application/json", authorization: "Bearer sk-2" },
    });
  });

  it("drops a trailing /v1 before composing the anthropic list url", () => {
    expect(discoverEndpoint("anthropic-messages", "https://api.anthropic.com/v1/", "ak")).toEqual({
      url: "https://api.anthropic.com/v1/models?limit=1000",
      headers: { accept: "application/json", "x-api-key": "ak", "anthropic-version": "2023-06-01" },
    });
  });

  it("keeps anthropic deployment paths in front of the version segment", () => {
    expect(discoverEndpoint("anthropic-messages", "https://gw.example.com/anthropic", "ak").url).toBe(
      "https://gw.example.com/anthropic/v1/models?limit=1000",
    );
  });

  it("lists gemini models with a page size and the google key header", () => {
    expect(discoverEndpoint("google-generative-ai", "https://generativelanguage.googleapis.com/v1beta", "gk")).toEqual({
      url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
      headers: { accept: "application/json", "x-goog-api-key": "gk" },
    });
  });

  it("accepts only the four supported api formats", () => {
    expect(isModelApiFormat("openai-completions")).toBe(true);
    expect(isModelApiFormat("openai-responses")).toBe(true);
    expect(isModelApiFormat("anthropic-messages")).toBe(true);
    expect(isModelApiFormat("google-generative-ai")).toBe(true);
    expect(isModelApiFormat("azure-openai")).toBe(false);
    expect(isModelApiFormat(undefined)).toBe(false);
  });
});

describe("discover preflight", () => {
  it("accepts a complete draft endpoint and returns the trimmed values", () => {
    expect(
      discoverPreflight({ api: "openai-completions", baseUrl: " https://gw.example.com/v1 ", apiKey: "sk-1" }),
    ).toEqual({ ok: true, api: "openai-completions", baseUrl: "https://gw.example.com/v1", apiKey: "sk-1" });
  });

  it("asks for the base url and api format when either is missing", () => {
    for (const input of [
      {},
      { api: "openai-completions" },
      { baseUrl: "https://gw.example.com/v1" },
      { api: "  ", baseUrl: "https://gw.example.com/v1" },
      { api: "openai-completions", baseUrl: "  " },
    ]) {
      const result = discoverPreflight(input);
      expect(result.ok).toBe(false);
      expect(result.ok ? null : result.code).toBe("missingEndpoint");
      expect(result.ok ? "" : discoverProblemMessage(result)).toBe("Base URL and API format are required");
    }
  });

  it("names the unsupported api format", () => {
    const result = discoverPreflight({ api: "azure", baseUrl: "https://gw.example.com/v1", apiKey: "sk-1" });
    expect(result.ok ? null : result.code).toBe("unsupportedApi");
    expect(result.ok ? null : result.params).toEqual({ api: "azure" });
    expect(result.ok ? "" : discoverProblemMessage(result)).toBe("Unsupported API format: azure");
  });

  it("rejects a blank or missing api key", () => {
    for (const apiKey of [undefined, "", "   "]) {
      const result = discoverPreflight({ api: "openai-completions", baseUrl: "https://gw.example.com/v1", apiKey });
      expect(result.ok ? null : result.code).toBe("emptyApiKey");
      expect(result.ok ? "" : discoverProblemMessage(result)).toBe("API key is empty");
    }
  });
});

describe("discover response parsing", () => {
  it("reads the openai data array and keeps server order", () => {
    const models = parseDiscoveredModels("openai-completions", {
      data: [{ id: "gpt-a", name: "GPT A", contextWindow: 128000, maxTokens: 4096 }, { id: "gpt-b" }],
    });
    expect(models).toEqual([
      { id: "gpt-a", name: "GPT A", contextWindow: 128000, maxTokens: 4096 },
      { id: "gpt-b", name: "gpt-b" },
    ]);
  });

  it("falls back to the models object and uses keys as ids", () => {
    const models = parseDiscoveredModels("anthropic-messages", {
      models: { "claude-x": { display_name: "Claude X" }, "claude-y": {} },
    });
    expect(models).toEqual([
      { id: "claude-x", name: "claude-x" },
      { id: "claude-y", name: "claude-y" },
    ]);
  });

  it("skips malformed entries instead of failing the whole list", () => {
    const models = parseDiscoveredModels("openai-completions", {
      data: [null, 42, {}, { id: "" }, { id: 7 }, { id: "good" }, "nope"],
    });
    expect(models).toEqual([{ id: "good", name: "good" }]);
  });

  it("keeps only the first entry for a repeated id", () => {
    const models = parseDiscoveredModels("openai-completions", {
      data: [{ id: "dup", name: "First" }, { id: "other" }, { id: "dup", name: "Second" }],
    });
    expect(models?.map((model) => `${model.id}:${model.name}`)).toEqual(["dup:First", "other:other"]);
  });

  it("reads every accepted spelling of the capacity fields", () => {
    const models = parseDiscoveredModels("openai-responses", {
      data: [
        { id: "a", context_window: 1000, max_output_tokens: 10 },
        { id: "b", context_length: 2000, maxTokens: 20 },
        { id: "c", max_input_tokens: 3000, max_tokens: 30 },
        { id: "d", limit: { context: 4000, output: 40 } },
        { id: "e", top_provider: { max_completion_tokens: 50 } },
        { id: "f", contextWindow: "9000", maxTokens: 0 },
      ],
    });
    expect(models).toEqual([
      { id: "a", name: "a", contextWindow: 1000, maxTokens: 10 },
      { id: "b", name: "b", contextWindow: 2000, maxTokens: 20 },
      { id: "c", name: "c", contextWindow: 3000, maxTokens: 30 },
      { id: "d", name: "d", contextWindow: 4000, maxTokens: 40 },
      { id: "e", name: "e", maxTokens: 50 },
      { id: "f", name: "f" },
    ]);
  });

  it("strips the gemini models prefix and skips entries that cannot chat", () => {
    const models = parseDiscoveredModels("google-generative-ai", {
      models: [
        {
          name: "models/gemini-2.0-flash",
          displayName: "Gemini 2.0 Flash",
          supportedGenerationMethods: ["generateContent", "countTokens"],
        },
        { name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"] },
        { name: "models/gemini-no-methods" },
      ],
    });
    expect(models).toEqual([
      { id: "gemini-2.0-flash", name: "gemini-2.0-flash" },
      { id: "gemini-no-methods", name: "gemini-no-methods" },
    ]);
  });

  it("does not filter other protocols by model name", () => {
    const models = parseDiscoveredModels("openai-completions", {
      data: [{ id: "text-embedding-3-large" }, { id: "whisper-1" }, { id: "tts-1" }],
    });
    expect(models?.map((model) => model.id)).toEqual(["text-embedding-3-large", "whisper-1", "tts-1"]);
  });

  it("reports an unrecognized shape instead of guessing", () => {
    expect(parseDiscoveredModels("openai-completions", { error: "nope" })).toBeNull();
    expect(parseDiscoveredModels("openai-completions", [])).toBeNull();
    expect(parseDiscoveredModels("openai-completions", null)).toBeNull();
    expect(parseDiscoveredModels("openai-completions", { data: "not-an-array" })).toBeNull();
  });
});

describe("discover selection", () => {
  const current: ModelEntry[] = [
    {
      id: "mine",
      name: "Mine",
      reasoning: true,
      thinkingLevelMap: { high: "high" },
      cost: { input: 1, output: 2 },
      compat: { supportsStore: false },
      input: ["text", "image"],
    },
    { id: "kept", name: "Kept" },
  ];
  const discovered: DiscoveredModel[] = [
    { id: "kept", name: "Kept", contextWindow: 1000, maxTokens: 100 },
    { id: "fresh", name: "Fresh", contextWindow: 2000, maxTokens: 200 },
    { id: "bare", name: "bare" },
  ];

  it("lists discovered models first and appends configured ones the endpoint forgot as local", () => {
    expect(
      discoverCandidates(current, discovered).map((item) => `${item.id}:${item.configured}:${item.local}`),
    ).toEqual(["kept:true:false", "fresh:false:false", "bare:false:false", "mine:true:true"]);
  });

  it("names local entries from the draft and falls back to the id", () => {
    const local = discoverCandidates([{ id: "named", name: "Draft Name" }, { id: "anonymous" }], []);
    expect(local.map((item) => `${item.id}:${item.name}`)).toEqual(["named:Draft Name", "anonymous:anonymous"]);
  });

  it("keeps locked entries even when their checkbox was not reported as checked", () => {
    expect(withDiscoveredSelection(current, discovered, ["kept"], ["mine"]).map((model) => model.id)).toEqual([
      "mine",
      "kept",
    ]);
  });

  it("adds a locked discovered model that is not configured yet", () => {
    expect(withDiscoveredSelection([], discovered, [], ["fresh", "unknown"]).map((model) => model.id)).toEqual([
      "fresh",
    ]);
  });

  it("keeps checked configured entries untouched and appends checked new models in discovery order", () => {
    const merged = withDiscoveredSelection(current, discovered, ["mine", "kept", "bare", "fresh", "unknown"]);
    expect(merged).toEqual([
      current[0],
      current[1],
      { id: "fresh", name: "Fresh", contextWindow: 2000, maxTokens: 200 },
      { id: "bare", name: "bare" },
    ]);
  });

  it("drops configured entries that were unchecked", () => {
    expect(withDiscoveredSelection(current, discovered, ["kept"]).map((model) => model.id)).toEqual(["kept"]);
  });

  it("does not add unchecked new models", () => {
    expect(withDiscoveredSelection([], discovered, []).map((model) => model.id)).toEqual([]);
  });
});
