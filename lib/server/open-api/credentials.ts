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
  type OpenApiConfiguredProject,
  type OpenApiExecutionConfig,
} from "../../shared/open-api-execution-config";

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
    permissionMode: values.permissionMode ?? DEFAULT_OPEN_API_EXECUTION_CONFIG.permissionMode,
    thinkingLevel: values.thinkingLevel,
  };
}

function executionConfigEquals(a: OpenApiExecutionConfig, b: OpenApiExecutionConfig): boolean {
  return (
    JSON.stringify(a) === JSON.stringify(b)
  );
}

export type OpenApiCredentialsEntry = {
  token: string;
  enabled: boolean;
  executionConfig?: OpenApiExecutionConfig;
};

type OpenApiTokenStore = Record<string, OpenApiCredentialsEntry>;

function storePath(): string {
  return dataPath(FILE_NAME);
}

function readStore(): OpenApiTokenStore {
  return readJsonSidecar<OpenApiTokenStore>(storePath(), {});
}

function writeStore(store: OpenApiTokenStore): void {
  writeJsonSidecar(storePath(), store);
}

function createToken(): string {
  return `owk_${randomBytes(24).toString("hex")}`;
}

function mutateEntry(cwd: string, mutate: (entry: OpenApiCredentialsEntry) => OpenApiCredentialsEntry | null): void {
  const store = readStore();
  const entry = store[cwd] ?? { token: createToken(), enabled: false };
  const next = mutate(entry);
  if (next === null) delete store[cwd];
  else store[cwd] = next;
  writeStore(store);
}

export function enableOpenApiEntry(cwd: string): OpenApiCredentialsEntry {
  const store = readStore();
  const entry = store[cwd] ?? { token: createToken(), enabled: false };
  const next = { ...entry, enabled: true };
  store[cwd] = next;
  writeStore(store);
  return next;
}

export function resetOpenApiToken(cwd: string): string {
  const token = createToken();
  mutateEntry(cwd, (entry) => ({ token, enabled: entry.enabled }));
  return token;
}

export function disableOpenApiToken(cwd: string): void {
  mutateEntry(cwd, (entry) => ({ ...entry, enabled: false }));
}

export type OpenApiConfiguredEntry = OpenApiConfiguredProject & {
  executionConfig: OpenApiExecutionConfig;
};

export function listOpenApiEntries(): OpenApiConfiguredEntry[] {
  return Object.entries(readStore()).map(([cwd, entry]) => ({
    cwd,
    enabled: entry.enabled,
    executionConfig: entry.executionConfig ?? DEFAULT_OPEN_API_EXECUTION_CONFIG,
  }));
}

export function readOpenApiEntry(cwd: string): OpenApiCredentialsEntry | null {
  return readStore()[cwd] ?? null;
}

export function readOpenApiExecutionConfig(cwd: string): OpenApiExecutionConfig {
  return readStore()[cwd]?.executionConfig ?? DEFAULT_OPEN_API_EXECUTION_CONFIG;
}

export function saveOpenApiExecutionConfig(
  cwd: string,
  raw: unknown,
): { config: OpenApiExecutionConfig; changed: boolean } {
  const config = normalizeExecutionConfig(validateExecutionConfig(raw));
  const store = readStore();
  const entry = store[cwd] ?? { token: createToken(), enabled: false };
  const changed = !executionConfigEquals(entry.executionConfig ?? DEFAULT_OPEN_API_EXECUTION_CONFIG, config);
  store[cwd] = { ...entry, executionConfig: config };
  writeStore(store);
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
  for (const [cwd, entry] of Object.entries(readStore())) {
    if (entry.enabled && entry.token === token) return cwd;
  }
  return null;
}
