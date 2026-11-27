import { ModelRuntime, SettingsManager, getAgentDir } from "@earendil-works/pi-coding-agent";
import { selectAllowedModels, type ModelRef } from "../../shared/h5-config";

export type H5ModelOption = ModelRef & { name: string };

export type H5ModelCatalog = {
  modelList: H5ModelOption[];
  current: ModelRef | null;
};

function defaultModelOf(
  available: readonly H5ModelOption[],
): ModelRef | null {
  try {
    const settings = SettingsManager.create(process.cwd(), getAgentDir());
    const provider = settings.getDefaultProvider();
    if (!provider) return null;
    return { provider, modelId: settings.getDefaultModel() ?? available[0]?.modelId ?? "" };
  } catch {
    return null;
  }
}

export async function readH5ModelCatalog(
  allowed: ModelRef[] | null,
): Promise<H5ModelCatalog> {
  let available: H5ModelOption[] = [];
  try {
    const runtime = await ModelRuntime.create();
    available = (await runtime.getAvailable()).map((model) => ({
      provider: model.provider,
      modelId: model.id,
      name: model.name,
    }));
  } catch {
    available = [];
  }
  const modelList = selectAllowedModels(available, allowed);
  const current = allowed && allowed.length > 0 ? allowed[0] : defaultModelOf(available);
  return { modelList, current };
}
