import type { ModelEntry } from "./models-config";

export type ModelApiFormat = "openai-completions" | "openai-responses" | "anthropic-messages" | "google-generative-ai";

export const MODEL_API_FORMATS: readonly ModelApiFormat[] = [
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
];

export const ANTHROPIC_VERSION = "2023-06-01";

export interface DiscoverEndpoint {
  url: string;
  headers: Record<string, string>;
}

export function isModelApiFormat(value: unknown): value is ModelApiFormat {
  return typeof value === "string" && (MODEL_API_FORMATS as readonly string[]).includes(value);
}

export type DiscoverPreflightIssue = "missingEndpoint" | "unsupportedApi" | "emptyApiKey";

export type DiscoverProblemCode =
  | DiscoverPreflightIssue
  | "invalidJson"
  | "missingEnvVar"
  | "commandFailed"
  | "commandEmpty"
  | "unreachable"
  | "responseReadFailed"
  | "responseTooLarge"
  | "keyRejected"
  | "upstreamError"
  | "notJson"
  | "noModels"
  | "requestFailed";

export interface DiscoverProblem {
  code: DiscoverProblemCode;
  params?: Record<string, string>;
}

export const DISCOVER_PROBLEM_TEXT: Record<DiscoverProblemCode, string> = {
  missingEndpoint: "Base URL and API format are required",
  unsupportedApi: "Unsupported API format: {api}",
  emptyApiKey: "API key is empty",
  invalidJson: "Invalid JSON",
  missingEnvVar: "Environment variable {name} is not set",
  commandFailed: "Shell command for the API key failed: {reason}",
  commandEmpty: "Shell command for the API key produced no output",
  unreachable: "Could not reach the endpoint: {reason}",
  responseReadFailed: "Could not read the endpoint response: {reason}",
  responseTooLarge: "The endpoint response exceeded the 4 MiB limit.",
  keyRejected: "The endpoint rejected the API key (HTTP {status}). Check the API Key.",
  upstreamError: "The endpoint returned an error ({status}){summary}",
  notJson: "The endpoint did not return JSON. Enter model IDs manually instead.",
  noModels: "The endpoint did not list any models. Enter model IDs manually instead.",
  requestFailed: "Discovery request failed (HTTP {status})",
};

export function isDiscoverProblemCode(value: unknown): value is DiscoverProblemCode {
  return typeof value === "string" && (DISCOVER_PROBLEM_TEXT as Record<string, string>)[value] !== undefined;
}

export function discoverProblemMessage(problem: DiscoverProblem): string {
  const template = DISCOVER_PROBLEM_TEXT[problem.code];
  const params = problem.params;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? params[name] : match));
}

export interface DiscoverModelsInput {
  api: string;
  baseUrl: string;
  apiKey: string;
}

export type DiscoverPreflightFailure = { ok: false } & DiscoverProblem;

export type DiscoverPreflightResult =
  { ok: true; api: ModelApiFormat; baseUrl: string; apiKey: string } | DiscoverPreflightFailure;

function trimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function discoverPreflight(input: {
  api?: unknown;
  baseUrl?: unknown;
  apiKey?: unknown;
}): DiscoverPreflightResult {
  const api = trimmedString(input.api);
  const baseUrl = trimmedString(input.baseUrl);
  if (!api || !baseUrl) return { ok: false, code: "missingEndpoint" };
  if (!isModelApiFormat(api)) return { ok: false, code: "unsupportedApi", params: { api } };
  const apiKey = typeof input.apiKey === "string" ? input.apiKey : "";
  if (!apiKey.trim()) return { ok: false, code: "emptyApiKey" };
  return { ok: true, api, baseUrl, apiKey };
}

function trimBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

function anthropicRoot(baseUrl: string): string {
  const trimmed = trimBaseUrl(baseUrl);
  return trimmed.endsWith("/v1") ? trimmed.slice(0, -"/v1".length) : trimmed;
}

export interface DiscoveredModel {
  id: string;
  name: string;
  contextWindow?: number;
  maxTokens?: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function contextWindowOf(entry: Record<string, unknown>): number | undefined {
  const limit = asRecord(entry.limit);
  return (
    positiveNumber(entry.contextWindow) ??
    positiveNumber(entry.context_window) ??
    positiveNumber(entry.context_length) ??
    positiveNumber(entry.max_input_tokens) ??
    positiveNumber(limit?.context)
  );
}

function maxTokensOf(entry: Record<string, unknown>): number | undefined {
  const limit = asRecord(entry.limit);
  const topProvider = asRecord(entry.top_provider);
  return (
    positiveNumber(entry.maxOutputTokens) ??
    positiveNumber(entry.max_output_tokens) ??
    positiveNumber(entry.maxTokens) ??
    positiveNumber(entry.max_tokens) ??
    positiveNumber(limit?.output) ??
    positiveNumber(topProvider?.max_completion_tokens)
  );
}

function stripGeminiPrefix(value: string): string {
  return value.startsWith("models/") ? value.slice("models/".length) : value;
}

function geminiCanChat(entry: Record<string, unknown> | null): boolean {
  const methods = entry?.supportedGenerationMethods;
  if (!Array.isArray(methods)) return true;
  return methods.includes("generateContent");
}

function rawEntries(payload: Record<string, unknown>): [unknown, unknown][] | null {
  if (Array.isArray(payload.data)) {
    return payload.data.map((item) => [asRecord(item)?.id, item]);
  }
  const models = payload.models;
  if (Array.isArray(models)) {
    return models.map((item) => [asRecord(item)?.id ?? asRecord(item)?.name, item]);
  }
  const record = asRecord(models);
  if (record) return Object.entries(record);
  return null;
}

function discoveredModel(api: ModelApiFormat, rawId: unknown, rawEntry: unknown): DiscoveredModel | null {
  const gemini = api === "google-generative-ai";
  const id = typeof rawId === "string" ? rawId.trim() : "";
  if (!id) return null;
  const entry = asRecord(rawEntry);
  if (gemini && !geminiCanChat(entry)) return null;
  const normalizedId = gemini ? stripGeminiPrefix(id) : id;
  if (!normalizedId) return null;
  const rawName = typeof entry?.name === "string" ? entry.name.trim() : "";
  const name = gemini ? stripGeminiPrefix(rawName || normalizedId) : rawName || normalizedId;
  const model: DiscoveredModel = { id: normalizedId, name };
  if (entry) {
    const contextWindow = contextWindowOf(entry);
    const maxTokens = maxTokensOf(entry);
    if (contextWindow !== undefined) model.contextWindow = contextWindow;
    if (maxTokens !== undefined) model.maxTokens = maxTokens;
  }
  return model;
}

export function parseDiscoveredModels(api: ModelApiFormat, payload: unknown): DiscoveredModel[] | null {
  const root = asRecord(payload);
  if (!root) return null;
  const entries = rawEntries(root);
  if (!entries) return null;
  const seen = new Set<string>();
  const models: DiscoveredModel[] = [];
  for (const [rawId, rawEntry] of entries) {
    const model = discoveredModel(api, rawId, rawEntry);
    if (!model || seen.has(model.id)) continue;
    seen.add(model.id);
    models.push(model);
  }
  return models;
}

export interface DiscoverCandidate extends DiscoveredModel {
  configured: boolean;
  local: boolean;
}

export function discoverCandidates(
  current: readonly ModelEntry[],
  discovered: readonly DiscoveredModel[],
): DiscoverCandidate[] {
  const configuredIds = new Set(current.map((model) => model.id));
  const discoveredIds = new Set(discovered.map((model) => model.id));
  const listed = discovered.map((model) => ({ ...model, configured: configuredIds.has(model.id), local: false }));
  const extra = current
    .filter((model) => !discoveredIds.has(model.id))
    .map((model) => ({ id: model.id, name: model.name?.trim() || model.id, configured: true, local: true }));
  return [...listed, ...extra];
}

export function withDiscoveredSelection(
  current: readonly ModelEntry[],
  discovered: readonly DiscoveredModel[],
  checkedIds: Iterable<string>,
  lockedIds: Iterable<string> = [],
): ModelEntry[] {
  const checked = new Set([...checkedIds, ...lockedIds]);
  const kept = current.filter((model) => checked.has(model.id));
  const configuredIds = new Set(current.map((model) => model.id));
  const added = discovered
    .filter((model) => checked.has(model.id) && !configuredIds.has(model.id))
    .map(discoveredModelEntry);
  return [...kept, ...added];
}

function discoveredModelEntry(model: DiscoveredModel): ModelEntry {
  const entry: ModelEntry = { id: model.id, name: model.name || model.id };
  if (model.contextWindow !== undefined) entry.contextWindow = model.contextWindow;
  if (model.maxTokens !== undefined) entry.maxTokens = model.maxTokens;
  return entry;
}

export function discoverEndpoint(api: ModelApiFormat, baseUrl: string, apiKey: string): DiscoverEndpoint {
  const accept = { accept: "application/json" };
  switch (api) {
    case "openai-completions":
    case "openai-responses":
      return { url: `${trimBaseUrl(baseUrl)}/models`, headers: { ...accept, authorization: `Bearer ${apiKey}` } };
    case "anthropic-messages":
      return {
        url: `${anthropicRoot(baseUrl)}/v1/models?limit=1000`,
        headers: { ...accept, "x-api-key": apiKey, "anthropic-version": ANTHROPIC_VERSION },
      };
    case "google-generative-ai":
      return { url: `${trimBaseUrl(baseUrl)}/models?pageSize=1000`, headers: { ...accept, "x-goog-api-key": apiKey } };
  }
}
