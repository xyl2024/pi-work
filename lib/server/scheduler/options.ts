import type { BackgroundPermissionMode } from "@/lib/shared/permission-mode";
import {
  BACKGROUND_PERMISSION_MODES,
  DEFAULT_BACKGROUND_PERMISSION_MODE,
} from "@/lib/shared/permission-mode";
import type { ToolSelection } from "@/lib/shared/types";

export const COMMON_TIMEZONES: readonly string[] = [
  "UTC",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Asia/Kolkata",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Moscow",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Australia/Sydney",
];

export interface SchedulerModelOption {
  provider: string;
  id: string;
  name: string;
}

export interface SchedulerOptionsModels {
  available: SchedulerModelOption[];
  thinkingLevels: Record<string, string[]>;
  defaultModel: { provider: string; modelId: string } | null;
}

export interface SchedulerToolOption {
  name: string;
  description: string;
}

export interface SchedulerOptions {
  models: SchedulerOptionsModels;
  permissionModes: { values: BackgroundPermissionMode[]; default: BackgroundPermissionMode };
  timezones: { common: string[]; server: string };
  notifications: { channels: string[] };
  cwd: { path: string; toolSelection: ToolSelection } | null;
  allowedRoots: string[];
  tools: SchedulerToolOption[] | null;
  errors: { models: string | null; tools: string | null };
}

export interface SchedulerOptionsInput {
  cwd?: string | null;
  withTools?: boolean;
}

export interface SchedulerOptionsDeps {
  readModels?: () => Promise<SchedulerOptionsModels>;
  listTools?: (cwd: string) => Promise<{ name: string; description?: string | null }[]>;
  readCwdToolSelection?: (cwd: string) => ToolSelection;
  readAllowedRoots?: () => Promise<Set<string>>;
  listNotificationChannels?: () => string[];
  serverTimezone?: () => string;
}

const EMPTY_MODELS: SchedulerOptionsModels = { available: [], thinkingLevels: {}, defaultModel: null };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readModelsFromRuntime(): Promise<SchedulerOptionsModels> {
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

function serverTimezoneFromRuntime(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

async function listNotificationChannelsFromRegistry(): Promise<string[]> {
  const { listNotificationChannelTypes } = await import("@/lib/server/notifications");
  return listNotificationChannelTypes();
}

function timezonesFor(server: string): { common: string[]; server: string } {
  const common = [...COMMON_TIMEZONES];
  if (server && !common.includes(server)) common.push(server);
  return { common, server };
}

export async function readSchedulerOptions(
  input: SchedulerOptionsInput = {},
  deps: SchedulerOptionsDeps = {},
): Promise<SchedulerOptions> {
  const readModels = deps.readModels ?? readModelsFromRuntime;
  const listTools = deps.listTools ?? listToolsFromRuntime;
  const readCwdToolSelection = deps.readCwdToolSelection ?? readCwdToolSelectionFromConfig;
  const readAllowedRoots = deps.readAllowedRoots ?? readAllowedRootsFromFileAccess;
  const listNotificationChannels = deps.listNotificationChannels ?? listNotificationChannelsFromRegistry;
  const readServerTimezone = deps.serverTimezone ?? serverTimezoneFromRuntime;

  const cwd = typeof input.cwd === "string" && input.cwd.trim() ? input.cwd : null;

  let models = EMPTY_MODELS;
  let modelsError: string | null = null;
  try {
    models = await readModels();
  } catch (error) {
    modelsError = errorText(error);
  }

  const allowedRoots = Array.from(await readAllowedRoots()).sort();
  const cwdSelection = cwd ? await readCwdToolSelection(cwd) : null;

  let notificationChannels: string[] = [];
  try {
    notificationChannels = await listNotificationChannels();
  } catch {
    notificationChannels = [];
  }

  let tools: SchedulerToolOption[] | null = null;
  let toolsError: string | null = null;
  if (input.withTools === true && cwd) {
    try {
      tools = (await listTools(cwd)).map((tool) => ({
        name: tool.name,
        description: typeof tool.description === "string" ? tool.description : "",
      }));
    } catch (error) {
      toolsError = errorText(error);
    }
  }

  return {
    models,
    permissionModes: {
      values: [...BACKGROUND_PERMISSION_MODES],
      default: DEFAULT_BACKGROUND_PERMISSION_MODE,
    },
    timezones: timezonesFor(readServerTimezone()),
    notifications: { channels: notificationChannels },
    cwd: cwd ? { path: cwd, toolSelection: cwdSelection ?? [] } : null,
    allowedRoots,
    tools,
    errors: { models: modelsError, tools: toolsError },
  };
}
