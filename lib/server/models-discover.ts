import {
  discoverEndpoint,
  parseDiscoveredModels,
  type DiscoveredModel,
  type DiscoverModelsInput,
  type DiscoverProblem,
  type DiscoverProblemCode,
  type ModelApiFormat,
} from "@/lib/shared/models-discover";

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const ERROR_BODY_MAX_CHARS = 300;

export type DiscoverModelsResult = { ok: true; models: DiscoveredModel[] } | { ok: false; problem: DiscoverProblem };

export type DiscoverModelsUpstreamInput = DiscoverModelsInput & { api: ModelApiFormat };

function scrub(text: string, secrets: readonly string[]): string {
  let output = text;
  for (const secret of secrets) {
    if (secret) output = output.split(secret).join("[REDACTED]");
  }
  return output.replace(/Bearer\s+[^\s"',;]+/gi, "Bearer [REDACTED]");
}

function scrubbedProblem(problem: DiscoverProblem, secrets: readonly string[]): DiscoverProblem {
  if (!problem.params) return { code: problem.code };
  const params: Record<string, string> = {};
  for (const [name, value] of Object.entries(problem.params)) params[name] = scrub(value, secrets);
  return { code: problem.code, params };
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
  input: DiscoverModelsUpstreamInput,
  callerSignal: AbortSignal,
): Promise<DiscoverModelsResult> {
  const secrets = [input.apiKey];
  const endpoint = discoverEndpoint(input.api, input.baseUrl, input.apiKey);
  const signal = AbortSignal.any([callerSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
  const fail = (code: DiscoverProblemCode, params?: Record<string, string>): DiscoverModelsResult => ({
    ok: false,
    problem: scrubbedProblem({ code, params }, secrets),
  });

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
    return fail("unreachable", { reason });
  }

  let text: string | null;
  try {
    text = await readBoundedText(response);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return fail("responseReadFailed", { reason });
  }
  if (text === null) return fail("responseTooLarge");

  if (response.status === 401 || response.status === 403) {
    return fail("keyRejected", { status: String(response.status) });
  }
  if (!response.ok) {
    const summary = errorBodySummary(text);
    const status = `${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
    return fail("upstreamError", { status, summary: summary ? `: ${summary}` : "" });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return fail("notJson");
  }
  const models = parseDiscoveredModels(input.api, payload);
  if (models === null) return fail("noModels");
  return { ok: true, models };
}
