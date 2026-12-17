import { ModelRuntime, SettingsManager, getAgentDir } from "@earendil-works/pi-coding-agent";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { refreshAuditModelRuntime } from "@/lib/server/llm-audit";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { modelIconsFromModelsJson } from "@/lib/shared/models-config";

export const dynamic = "force-dynamic";

const log = createLogger("api/models");

type RuntimeModelInfo = {
  id: string;
  name: string;
  provider: string;
  api: string;
  baseUrl: string;
  reasoning: boolean;
  thinkingLevelMap?: Record<string, string | null>;
  input: string[];
  cost: unknown;
  contextWindow: number;
  maxTokens: number;
  headers?: Record<string, string>;
  compat?: Record<string, unknown>;
};

function serializeModel(model: {
  id: string;
  name: string;
  provider: string;
  api: string;
  baseUrl: string;
  reasoning: boolean;
  thinkingLevelMap?: Record<string, string | null>;
  input: readonly string[];
  cost: unknown;
  contextWindow: number;
  maxTokens: number;
  headers?: Record<string, string>;
  compat?: object;
}): RuntimeModelInfo {
  return {
    id: model.id,
    name: model.name,
    provider: model.provider,
    api: model.api,
    baseUrl: model.baseUrl,
    reasoning: model.reasoning,
    thinkingLevelMap: model.thinkingLevelMap ? { ...model.thinkingLevelMap } : undefined,
    input: [...model.input],
    cost: model.cost,
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
    headers: model.headers ? { ...model.headers } : undefined,
    compat: model.compat ? { ...model.compat } : undefined,
  };
}

async function readModelIcons(): Promise<Record<string, string>> {
  try {
    return modelIconsFromModelsJson(JSON.parse(await readFile(join(getAgentDir(), "models.json"), "utf-8")));
  } catch (error) {
    log.warn("failed to read models.json for icons", { error });
    return {};
  }
}

export async function GET(req: Request) {
  const startedAt = Date.now();
  const params = new URL(req.url).searchParams;
  const refreshCatalog = params.get("refresh") === "true";
  const refreshProvider = params.get("provider")?.trim() || undefined;
  const nameMap = new Map<string, string>();
  let modelList: RuntimeModelInfo[] = [];
  let catalog: {
    providers: Array<{
      id: string;
      name: string;
      baseUrl?: string;
      headers?: Record<string, string | null>;
      dynamic: boolean;
      auth: ReturnType<ModelRuntime["getProviderAuthStatus"]>;
      models: RuntimeModelInfo[];
    }>;
    modelCount: number;
  } = { providers: [], modelCount: 0 };
  let defaultModel: { provider: string; modelId: string } | null = null;
  const thinkingLevels: Record<string, string[]> = {};
  const thinkingLevelMaps: Record<string, Record<string, string | null>> = {};
  const modelIcons = await readModelIcons();

  try {
    const agentDir = getAgentDir();
    const runtime = await ModelRuntime.create();
    if (refreshCatalog) {
      await runtime.refresh({
        allowNetwork: true,
        force: true,
        ...(refreshProvider ? { providers: [refreshProvider] } : {}),
      });
      try {
        await refreshAuditModelRuntime(refreshProvider ? { providers: [refreshProvider] } : {});
      } catch (error) {
        log.warn("shared model runtime sync failed", { error, refreshProvider });
      }
    }
    const available = await runtime.getAvailable();
    modelList = available.map(serializeModel);

    const allModels = runtime.getModels();
    const modelsByProvider = new Map<string, RuntimeModelInfo[]>();
    for (const model of allModels) {
      const models = modelsByProvider.get(model.provider) ?? [];
      models.push(serializeModel(model));
      modelsByProvider.set(model.provider, models);
    }
    catalog = {
      providers: runtime.getProviders().map((provider) => ({
        id: provider.id,
        name: provider.name,
        baseUrl: provider.baseUrl,
        headers: provider.headers ? { ...provider.headers } : undefined,
        dynamic: typeof provider.refreshModels === "function",
        auth: runtime.getProviderAuthStatus(provider.id),
        models: modelsByProvider.get(provider.id) ?? [],
      })),
      modelCount: allModels.length,
    };

    for (const m of available) {
      const key = `${m.provider}:${m.id}`;
      nameMap.set(key, m.name);
      thinkingLevels[key] = getSupportedThinkingLevels(m);
      if (m.thinkingLevelMap) thinkingLevelMaps[key] = m.thinkingLevelMap;
    }

    const settings = SettingsManager.create(process.cwd(), agentDir);
    const provider = settings.getDefaultProvider();
    const modelId = settings.getDefaultModel();
    if (provider) {
      defaultModel = { provider, modelId: modelId ?? available[0]?.id ?? "" };
    }
    log.info("models loaded", {
      count: modelList.length,
      defaultProvider: defaultModel?.provider,
      defaultModelId: defaultModel?.modelId,
      refreshCatalog,
      refreshProvider,
      durationMs: elapsedMs(startedAt),
    });
  } catch (error) {
    log.warn("models load failed; returning empty list", { error, durationMs: elapsedMs(startedAt) });
  }

  return Response.json({
    models: Object.fromEntries(nameMap),
    modelList,
    catalog,
    defaultModel,
    thinkingLevels,
    thinkingLevelMaps,
    modelIcons,
  });
}
