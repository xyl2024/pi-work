import { NextResponse } from "next/server";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { join, dirname } from "path";
import { ModelRuntime, getAgentDir } from "@earendil-works/pi-coding-agent";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { withConvertedProvider, type ConvertedProviderSource } from "@/lib/shared/models-config-draft";
import type { ModelEntry, ModelsJson } from "@/lib/shared/models-config";

export const dynamic = "force-dynamic";

const log = createLogger("api/models-config/convert");

interface ConvertBody {
  providerId?: string;
  modelIds?: string[];
}

function getModelsPath(): string {
  return join(getAgentDir(), "models.json");
}

function readModelsJson(): ModelsJson {
  try {
    return JSON.parse(readFileSync(getModelsPath(), "utf8")) as ModelsJson;
  } catch {
    return { providers: {} };
  }
}

function toModelEntry(model: {
  id: string;
  name: string;
  api: string;
  baseUrl: string;
  reasoning: boolean;
  thinkingLevelMap?: Record<string, string | null>;
  input: readonly string[];
  contextWindow: number;
  maxTokens: number;
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number; tiers?: unknown[] };
  compat?: object;
}): ModelEntry {
  return {
    id: model.id,
    name: model.name,
    api: model.api,
    baseUrl: model.baseUrl,
    reasoning: model.reasoning,
    thinkingLevelMap: model.thinkingLevelMap ? { ...model.thinkingLevelMap } : undefined,
    input: [...model.input],
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
    cost: {
      input: model.cost.input,
      output: model.cost.output,
      cacheRead: model.cost.cacheRead,
      cacheWrite: model.cost.cacheWrite,
      tiers: model.cost.tiers ? [...model.cost.tiers] : undefined,
    },
    compat: model.compat ? { ...model.compat } : undefined,
  };
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const body = (await req.json()) as ConvertBody;
    const providerId = body.providerId?.trim();
    const modelIds = [...new Set(body.modelIds?.map((id) => id.trim()).filter(Boolean) ?? [])];
    if (!providerId) return NextResponse.json({ error: "providerId is required" }, { status: 400 });
    if (modelIds.length === 0) return NextResponse.json({ error: "modelIds is required" }, { status: 400 });

    const runtime = await ModelRuntime.create();
    const provider = runtime.getProviders().find((p) => p.id === providerId);
    if (!provider) return NextResponse.json({ error: `Unknown provider: ${providerId}` }, { status: 404 });

    const selected = runtime
      .getModels()
      .filter((m) => m.provider === providerId && modelIds.includes(m.id))
      .map(toModelEntry);
    if (selected.length === 0) {
      return NextResponse.json({ error: `No matching models for provider: ${providerId}` }, { status: 400 });
    }

    const auth = await runtime.getAuth(providerId);
    const apiKey = auth?.auth.apiKey;
    if (!apiKey) {
      return NextResponse.json({ error: `No API key configured for provider: ${providerId}` }, { status: 409 });
    }

    const source: ConvertedProviderSource = {
      providerId,
      baseUrl: provider.baseUrl,
      headers: provider.headers ? { ...provider.headers } : undefined,
      apiKey,
      models: selected,
    };
    const reservedNames = runtime.getProviders().map((p) => p.id);
    const config = readModelsJson();
    const { config: updated, name } = withConvertedProvider(config, reservedNames, source);

    const path = getModelsPath();
    if (!existsSync(dirname(path))) mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(updated, null, 2), "utf8");

    log.info("provider converted to custom", {
      providerId,
      name,
      modelCount: selected.length,
      durationMs: elapsedMs(startedAt),
    });
    return NextResponse.json({ name, modelCount: selected.length });
  } catch (error) {
    log.error("provider conversion failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
