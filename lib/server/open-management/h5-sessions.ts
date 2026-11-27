import { dataPath } from "../data-dir";
import { readJsonSidecar, writeJsonSidecar } from "../json-sidecar";
import { readH5Config } from "../open-api/credentials";
import { activeH5InstanceCount } from "./h5-instances";

export { H5_IDLE_RELEASE_MS } from "./h5-limits";

const FILE_NAME = "open-management-h5-sessions.json";

export type H5SessionMapping = {
  sessionId: string;
  sessionFile: string;
  lastActiveAt: number;
};

type H5SessionStore = Record<string, Record<string, H5SessionMapping>>;

function storePath(): string {
  return dataPath(FILE_NAME);
}

function readStore(): H5SessionStore {
  return readJsonSidecar<H5SessionStore>(storePath(), {});
}

function slugOf(cwd: string): string | null {
  return readH5Config(cwd).slug;
}

export function readH5SessionMapping(
  slug: string,
  instanceId: string,
): H5SessionMapping | null {
  return readStore()[slug]?.[instanceId] ?? null;
}

export function writeH5SessionMapping(
  slug: string,
  instanceId: string,
  mapping: Omit<H5SessionMapping, "lastActiveAt"> & { lastActiveAt?: number },
): H5SessionMapping {
  const store = readStore();
  const instances = store[slug] ?? {};
  const entry: H5SessionMapping = {
    sessionId: mapping.sessionId,
    sessionFile: mapping.sessionFile,
    lastActiveAt: mapping.lastActiveAt ?? Date.now(),
  };
  instances[instanceId] = entry;
  store[slug] = instances;
  writeJsonSidecar(storePath(), store);
  return entry;
}

export function listH5SessionInstances(slug: string): [string, H5SessionMapping][] {
  return Object.entries(readStore()[slug] ?? {});
}

export type H5SessionMappingEntry = {
  slug: string;
  instanceId: string;
  mapping: H5SessionMapping;
};

export function listH5SessionMappings(): H5SessionMappingEntry[] {
  const store = readStore();
  const entries: H5SessionMappingEntry[] = [];
  for (const [slug, instances] of Object.entries(store)) {
    for (const [instanceId, mapping] of Object.entries(instances)) {
      entries.push({ slug, instanceId, mapping });
    }
  }
  return entries;
}

export function touchH5SessionMapping(
  slug: string,
  instanceId: string,
  now: number = Date.now(),
): void {
  const store = readStore();
  const mapping = store[slug]?.[instanceId];
  if (!mapping) return;
  mapping.lastActiveAt = now;
  writeJsonSidecar(storePath(), store);
}

export function activeH5SessionCount(cwd: string): number {
  const slug = slugOf(cwd);
  if (!slug) return 0;
  return activeH5InstanceCount(slug);
}

export function clearH5SessionInstances(slug: string): void {
  const store = readStore();
  if (!store[slug]) return;
  delete store[slug];
  writeJsonSidecar(storePath(), store);
}

export function h5SlugOf(cwd: string): string | null {
  return slugOf(cwd);
}
