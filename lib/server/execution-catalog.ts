import type { ToolSelection } from "@/lib/shared/types";

export interface SchedulerModelOption {
  provider: string;
  id: string;
  name: string;
}

export interface SchedulerModelCatalog {
  available: SchedulerModelOption[];
  thinkingLevels: Record<string, string[]>;
  defaultModel: { provider: string; modelId: string } | null;
}

export interface SchedulerWorkspaceOption {
  path: string;
  defaultTools: ToolSelection;
  isServerCwd: boolean;
}

export interface SchedulerWorkspaceCatalog {
  serverCwd: string;
  roots: SchedulerWorkspaceOption[];
}

export interface SchedulerToolOption {
  name: string;
  description: string;
}

export interface SchedulerCatalogDeps {
  readModels?: () => Promise<SchedulerModelCatalog>;
  listTools?: (cwd: string) => Promise<{ name: string; description?: string | null }[]>;
  readCwdToolSelection?: (cwd: string) => ToolSelection;
  readAllowedRoots?: () => Promise<Set<string>>;
}

const EMPTY_MODELS: SchedulerModelCatalog = { available: [], thinkingLevels: {}, defaultModel: null };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readModelsFromRuntime(): Promise<SchedulerModelCatalog> {
  const { ModelRuntime, SettingsManager, getAgentDir } = await import("@earendil-works/pi-coding-agent");
  const { getSupportedThinkingLevels } = await import("@earendil-works/pi-ai");
  const runtime = await ModelRuntime.create();
  const available = await runtime.getAvailable();
  const thinkingLevels: Record<string, string[]> = {};
  for (const model of available) {
    thinkingLevels[`${model.provider}:${model.id}`] = getSupportedThinkingLevels(model);
  }
  const settings = SettingsManager.create(process.cwd(), getAgentDir());
  const provider = settings.getDefaultProvider();
  const modelId = settings.getDefaultModel();
  return {
    available: available.map((model) => ({ provider: model.provider, id: model.id, name: model.name })),
    thinkingLevels,
    defaultModel: provider ? { provider, modelId: modelId ?? "" } : null,
  };
}

async function listToolsFromRuntime(cwd: string): Promise<{ name: string; description?: string | null }[]> {
  const { startRpcSession } = await import("@/lib/server/rpc-manager");
  const probeKey = `__options_probe__${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const { session } = await startRpcSession(probeKey, "", cwd, "all", "user");
  try {
    return (await session.send({ type: "get_tools" })) as { name: string; description?: string | null }[];
  } finally {
    session.destroy();
  }
}

async function readCwdToolSelectionFromConfig(cwd: string): Promise<ToolSelection> {
  const { resolveCwdToolSelection } = await import("@/lib/server/cwd-tools-config");
  return resolveCwdToolSelection(cwd);
}

async function readAllowedRootsFromFileAccess(): Promise<Set<string>> {
  const { getAllowedRoots } = await import("@/lib/server/file-access");
  return getAllowedRoots();
}

export async function readModelCatalog(
  deps: SchedulerCatalogDeps = {},
): Promise<{ catalog: SchedulerModelCatalog; error: string | null }> {
  const readModels = deps.readModels ?? readModelsFromRuntime;
  try {
    return { catalog: await readModels(), error: null };
  } catch (error) {
    return { catalog: EMPTY_MODELS, error: errorText(error) };
  }
}

export async function readWorkspaceCatalog(deps: SchedulerCatalogDeps = {}): Promise<SchedulerWorkspaceCatalog> {
  const readAllowedRoots = deps.readAllowedRoots ?? readAllowedRootsFromFileAccess;
  const readCwdToolSelection = deps.readCwdToolSelection ?? readCwdToolSelectionFromConfig;
  const serverCwd = process.cwd();
  const roots = Array.from(await readAllowedRoots()).sort();
  const options: SchedulerWorkspaceOption[] = [];
  for (const path of roots) {
    options.push({ path, defaultTools: await readCwdToolSelection(path), isServerCwd: path === serverCwd });
  }
  return { serverCwd, roots: options };
}

export async function readToolCatalog(
  cwd: string,
  deps: SchedulerCatalogDeps = {},
): Promise<{ tools: SchedulerToolOption[]; error: string | null }> {
  const listTools = deps.listTools ?? listToolsFromRuntime;
  try {
    const tools = await listTools(cwd);
    return {
      tools: tools.map((tool) => ({
        name: tool.name,
        description: typeof tool.description === "string" ? tool.description : "",
      })),
      error: null,
    };
  } catch (error) {
    return { tools: [], error: errorText(error) };
  }
}
