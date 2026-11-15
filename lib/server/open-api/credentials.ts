import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";
import { dataPath } from "../data-dir";

const FILE_NAME = "open-api-tokens.json";

export type OpenApiEntry = {
  token: string;
  enabled: boolean;
};

type OpenApiTokenStore = Record<string, OpenApiEntry>;

function storePath(): string {
  return dataPath(FILE_NAME);
}

function readStore(): OpenApiTokenStore {
  if (!existsSync(storePath())) return {};
  try {
    const parsed = JSON.parse(readFileSync(storePath(), "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as OpenApiTokenStore;
  } catch {
    return {};
  }
}

function writeStore(store: OpenApiTokenStore): void {
  const file = storePath();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(store, null, 2) + "\n", "utf8");
  try {
    chmodSync(file, 0o600);
  } catch {}
}

function createToken(): string {
  return `owk_${randomBytes(24).toString("hex")}`;
}

function mutateEntry(cwd: string, mutate: (entry: OpenApiEntry) => OpenApiEntry | null): void {
  const store = readStore();
  const entry = store[cwd] ?? { token: createToken(), enabled: false };
  const next = mutate(entry);
  if (next === null) delete store[cwd];
  else store[cwd] = next;
  writeStore(store);
}

export function generateOpenApiToken(cwd: string): string {
  const token = createToken();
  mutateEntry(cwd, () => ({ token, enabled: true }));
  return token;
}

export function enableOpenApiEntry(cwd: string): OpenApiEntry {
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

export function enableOpenApiToken(cwd: string): void {
  mutateEntry(cwd, (entry) => ({ ...entry, enabled: true }));
}

export function disableOpenApiToken(cwd: string): void {
  mutateEntry(cwd, (entry) => ({ ...entry, enabled: false }));
}

export function readOpenApiEntry(cwd: string): OpenApiEntry | null {
  return readStore()[cwd] ?? null;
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
