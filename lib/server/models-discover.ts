import {
  discoverEndpoint,
  parseDiscoveredModels,
  type DiscoveredModel,
  type ModelApiFormat,
} from "@/lib/shared/models-discover";

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const ERROR_BODY_MAX_CHARS = 300;

export type DiscoverModelsResult = { ok: true; models: DiscoveredModel[] } | { ok: false; error: string };

export interface DiscoverModelsInput {
  api: ModelApiFormat;
  baseUrl: string;
  apiKey: string;
}

function scrub(text: string, secrets: readonly string[]): string {
  let output = text;
  for (const secret of secrets) {
    if (secret) output = output.split(secret).join("[REDACTED]");
  }
  return output.replace(/Bearer\s+[^\s"',;]+/gi, "Bearer [REDACTED]");
}

function errorBodySummary(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, ERROR_BODY_MAX_CHARS);
}

async function readBoundedText(response: Response): Promise<string | null> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) return null;
  const text = await response.text();
  return Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES ? null : text;
}

export async function discoverModelsUpstream(
  input: DiscoverModelsInput,
  callerSignal: AbortSignal,
): Promise<DiscoverModelsResult> {
  const secrets = [input.apiKey];
  const endpoint = discoverEndpoint(input.api, input.baseUrl, input.apiKey);
  const signal = AbortSignal.any([callerSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
  const fail = (error: string): DiscoverModelsResult => ({ ok: false, error: scrub(error, secrets) });

  let response: Response;
  try {
    response = await fetch(endpoint.url, {
      method: "GET",
      headers: endpoint.headers,
      redirect: "error",
      signal,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return fail(`Could not reach the endpoint: ${reason}`);
  }

  let text: string | null;
  try {
    text = await readBoundedText(response);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return fail(`Could not read the endpoint response: ${reason}`);
  }
  if (text === null) return fail("The endpoint response exceeded the 4 MiB limit.");

  if (response.status === 401 || response.status === 403) {
    return fail(`The endpoint rejected the API key (HTTP ${response.status}). Check the API Key.`);
  }
  if (!response.ok) {
    const summary = errorBodySummary(text);
    const status = `${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
    return fail(`The endpoint returned an error (${status})${summary ? `: ${summary}` : ""}`);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return fail("The endpoint did not return JSON. Enter model IDs manually instead.");
  }
  const models = parseDiscoveredModels(input.api, payload);
  if (models === null) return fail("The endpoint did not list any models. Enter model IDs manually instead.");
  return { ok: true, models };
}
