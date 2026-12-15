import { NextResponse } from "next/server";
import { resolveConfigValue } from "@/lib/server/config-value";
import { discoverModelsUpstream } from "@/lib/server/models-discover";
import { isModelApiFormat } from "@/lib/shared/models-discover";

export const dynamic = "force-dynamic";

function reject(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reject("Invalid JSON");
  }
  const { api, baseUrl, apiKey } = (body ?? {}) as Record<string, unknown>;
  if (typeof baseUrl !== "string" || !baseUrl.trim()) return reject("api and baseUrl are required");
  if (typeof api !== "string" || !api.trim()) return reject("api and baseUrl are required");
  if (!isModelApiFormat(api)) return reject(`Unsupported API format: ${api}`);
  if (typeof apiKey !== "string" || !apiKey.trim()) return reject("API key is empty");

  const resolved = resolveConfigValue(apiKey);
  if (!resolved.ok) return reject(resolved.error);
  if (!resolved.value.trim()) return reject("API key is empty");

  const result = await discoverModelsUpstream({ api, baseUrl, apiKey: resolved.value.trim() }, request.signal);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json({ models: result.models }, { headers: { "Cache-Control": "no-store" } });
}
