import { randomBytes } from "node:crypto";
import { dataPath } from "../data-dir";
import { readJsonSidecar, writeJsonSidecar } from "../json-sidecar";
import {
  SchedulerValidationError,
  validateExecutionConfig,
  type ExecutionConfigValues,
} from "../scheduler/store";
import {
  DEFAULT_OPEN_API_EXECUTION_CONFIG,
  OPEN_API_THINKING_LEVELS,
  openApiExecutionConfigEquals,
  type OpenApiConfiguredProject,
  type OpenApiExecutionConfig,
} from "../../shared/open-api-execution-config";
import {
  H5ConfigValidationError,
  defaultH5Config,
  h5ConfigEquals,
  validateH5ConfigInput,
  type H5Config,
} from "../../shared/h5-config";
import {
  normalizeOpenManagementEntry,
  openManagementEntryToStorage,
  type OpenManagementEntry,
} from "../../shared/open-management-entry";

const FILE_NAME = "open-api-tokens.json";

function normalizeExecutionConfig(values: ExecutionConfigValues): OpenApiExecutionConfig {
  if (
    values.thinkingLevel !== null &&
    !(OPEN_API_THINKING_LEVELS as readonly string[]).includes(values.thinkingLevel)
  ) {
    throw new SchedulerValidationError(
      "thinkingLevel",
      `thinkingLevel must be one of: ${OPEN_API_THINKING_LEVELS.join(", ")}`,
    );
  }
  return {
    model: values.provider && values.modelId ? { provider: values.provider, modelId: values.modelId } : null,
    toolNames: values.toolNames,
    sandboxPolicy: values.sandboxPolicy ?? { ...DEFAULT_OPEN_API_EXECUTION_CONFIG.sandboxPolicy },
    thinkingLevel: values.thinkingLevel,
  };
}

export type OpenApiCredentialsEntry = OpenManagementEntry;

type RawStore = Record<string, unknown>;

function storePath(): string {
  return dataPath(FILE_NAME);
}

function readRawStore(): RawStore {
  return readJsonSidecar<RawStore>(storePath(), {});
}

function writeRawStore(store: RawStore): void {
  writeJsonSidecar(storePath(), store);
}

function createToken(): string {
  return `owk_${randomBytes(24).toString("hex")}`;
}

function createH5Slug(): string {
  return randomBytes(32).toString("base64url");
}

function freshEntry(): OpenManagementEntry {
  return {
    enabled: false,
    token: createToken(),
    api: { enabled: false, executionConfig: { ...DEFAULT_OPEN_API_EXECUTION_CONFIG } },
    h5: defaultH5Config(),
  };
}

function readEntry(cwd: string): OpenManagementEntry | null {
  const raw = readRawStore()[cwd];
  return raw === undefined ? null : normalizeOpenManagementEntry(cwd, raw);
}

function ensureEntry(store: RawStore, cwd: string): OpenManagementEntry {
  return normalizeOpenManagementEntry(cwd, store[cwd] ?? openManagementEntryToStorage(freshEntry()));
}

function writeEntry(store: RawStore, cwd: string, entry: OpenManagementEntry): OpenManagementEntry {
  store[cwd] = openManagementEntryToStorage(entry);
  return entry;
}

function mutateEntry(
  cwd: string,
  mutate: (entry: OpenManagementEntry) => OpenManagementEntry,
): OpenManagementEntry {
  const store = readRawStore();
  const entry = writeEntry(store, cwd, mutate(ensureEntry(store, cwd)));
  writeRawStore(store);
  return entry;
}

export function enableOpenApiEntry(cwd: string): OpenManagementEntry {
  return mutateEntry(cwd, (entry) => ({
    ...entry,
    enabled: true,
    api: { ...entry.api, enabled: true },
  }));
}

export function resetOpenApiToken(cwd: string): string {
  const token = createToken();
  mutateEntry(cwd, (entry) => ({ ...entry, token }));
  return token;
}

export function disableOpenApiToken(cwd: string): void {
  mutateEntry(cwd, (entry) => ({ ...entry, api: { ...entry.api, enabled: false } }));
}

export function enableOpenManagementGate(cwd: string): OpenManagementEntry {
  return mutateEntry(cwd, (entry) => ({ ...entry, enabled: true }));
}

export function disableOpenManagementGate(cwd: string): OpenManagementEntry {
  return mutateEntry(cwd, (entry) => ({ ...entry, enabled: false }));
}

export function enableH5Entry(cwd: string): OpenManagementEntry {
  return mutateEntry(cwd, (entry) => ({
    ...entry,
    enabled: true,
    h5: { ...entry.h5, enabled: true, slug: entry.h5.slug ?? createH5Slug() },
  }));
}

export function resetH5Slug(cwd: string): string {
  const slug = createH5Slug();
  mutateEntry(cwd, (entry) => ({ ...entry, h5: { ...entry.h5, slug } }));
  return slug;
}

export function disableH5Entry(cwd: string): void {
  mutateEntry(cwd, (entry) => ({ ...entry, h5: { ...entry.h5, enabled: false } }));
}

export function readH5Config(cwd: string): H5Config {
  const h5 = readEntry(cwd)?.h5;
  if (!h5) return defaultH5Config();
  return { ...h5, toolNames: [...h5.toolNames], allowedModels: h5.allowedModels?.map((model) => ({ ...model })) ?? null };
}

export function saveH5Config(
  cwd: string,
  raw: unknown,
): { config: H5Config; changed: boolean } {
  const store = readRawStore();
  const entry = ensureEntry(store, cwd);
  const current = entry.h5;
  let normalized: H5Config;
  try {
    normalized = validateH5ConfigInput(raw);
  } catch (err) {
    if (err instanceof H5ConfigValidationError) {
      throw new SchedulerValidationError(err.field, err.message);
    }
    throw err;
  }
  const next: H5Config = { ...normalized, enabled: current.enabled, slug: current.slug };
  const changed = !h5ConfigEquals(current, next);
  writeEntry(store, cwd, { ...entry, h5: next });
  writeRawStore(store);
  return { config: next, changed };
}

export type OpenApiConfiguredEntry = OpenApiConfiguredProject & {
  executionConfig: OpenApiExecutionConfig;
  api: { enabled: boolean; executionConfig: OpenApiExecutionConfig };
  h5: H5Config;
};

export function listOpenApiEntries(): OpenApiConfiguredEntry[] {
  return Object.entries(readRawStore()).map(([cwd, raw]) => {
    const entry = normalizeOpenManagementEntry(cwd, raw);
    return {
      cwd,
      enabled: entry.enabled,
      executionConfig: entry.api.executionConfig,
      api: entry.api,
      h5: entry.h5,
    };
  });
}

export function readOpenApiEntry(cwd: string): OpenManagementEntry | null {
  return readEntry(cwd);
}

export function readOpenApiExecutionConfig(cwd: string): OpenApiExecutionConfig {
  return readEntry(cwd)?.api.executionConfig ?? DEFAULT_OPEN_API_EXECUTION_CONFIG;
}

export function saveOpenApiExecutionConfig(
  cwd: string,
  raw: unknown,
): { config: OpenApiExecutionConfig; changed: boolean } {
  const config = normalizeExecutionConfig(validateExecutionConfig(raw));
  const store = readRawStore();
  const entry = ensureEntry(store, cwd);
  const changed = !openApiExecutionConfigEquals(entry.api.executionConfig, config);
  writeEntry(store, cwd, { ...entry, api: { ...entry.api, executionConfig: config } });
  writeRawStore(store);
  return { config, changed };
}

function bearerTokenFrom(req: { headers: { get(name: string): string | null } }): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token?.trim()) return null;
  return token.trim();
}

export function resolveBearerCwd(
  req: { headers: { get(name: string): string | null } },
): string | null {
  const token = bearerTokenFrom(req);
  if (!token) return null;
  for (const [cwd, raw] of Object.entries(readRawStore())) {
    const entry = normalizeOpenManagementEntry(cwd, raw);
    if (entry.enabled && entry.api.enabled && entry.token === token) return cwd;
  }
  return null;
}

export function resolveH5ChannelBySlug(
  slug: string,
): { cwd: string; config: H5Config } | null {
  if (!slug) return null;
  for (const [cwd, raw] of Object.entries(readRawStore())) {
    const entry = normalizeOpenManagementEntry(cwd, raw);
    if (entry.enabled && entry.h5.enabled && entry.h5.slug === slug) {
      return { cwd, config: entry.h5 };
    }
  }
  return null;
}
