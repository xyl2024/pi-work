import { NextResponse } from "next/server";
import { resolveConfigValue } from "@/lib/server/config-value";
import { discoverModelsUpstream } from "@/lib/server/models-discover";
import { discoverPreflight, discoverProblemMessage, type DiscoverProblem } from "@/lib/shared/models-discover";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function respond(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function reject(problem: DiscoverProblem) {
  return respond({ error: discoverProblemMessage(problem), code: problem.code, params: problem.params }, 400);
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reject({ code: "invalidJson" });
  }
  const { api, baseUrl, apiKey } = (body ?? {}) as Record<string, unknown>;
  const preflight = discoverPreflight({ api, baseUrl, apiKey });
  if (!preflight.ok) return reject(preflight);

  const resolved = resolveConfigValue(preflight.apiKey);
  if (!resolved.ok) return reject(resolved.problem);
  if (!resolved.value.trim()) return reject({ code: "emptyApiKey" });

  const result = await discoverModelsUpstream(
    { api: preflight.api, baseUrl: preflight.baseUrl, apiKey: resolved.value.trim() },
    request.signal,
  );
  if (!result.ok) {
    return respond(
      {
        error: discoverProblemMessage(result.problem),
        code: result.problem.code,
        params: result.problem.params,
      },
      502,
    );
  }
  return respond({ models: result.models }, 200);
}
