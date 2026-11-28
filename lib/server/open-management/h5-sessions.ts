import { dataPath } from "../data-dir";
import { readJsonSidecar, writeJsonSidecar } from "../json-sidecar";
import { readH5Config } from "../open-api/credentials";
import { sessionSourceOf, type SessionSourceKind } from "../../shared/session-source-marker";
import {
  activeH5InstanceCount as activeInstanceCount,
  isH5InstanceActive,
} from "./h5-instances";

const FILE_NAME = "open-management-h5-sessions.json";

export type H5SessionMapping = {
  sessionId: string;
  sessionFile: string;
  lastActiveAt: number;
  source?: SessionSourceKind;
};

export type H5SessionBinding = {
  slug: string;
  instanceId: string;
  mapping: H5SessionMapping;
};

type H5SessionStore = Record<string, Record<string, H5SessionMapping>>;

export type H5BindInput = {
  sessionId: string;
  sessionFile: string;
  source: SessionSourceKind;
  lastActiveAt?: number;
};

export type H5BindResult =
  | { ok: true; mapping: H5SessionMapping }
  | { ok: false; conflict: "session_in_use"; instanceId: string };

function storePath(): string {
  return dataPath(FILE_NAME);
}

function readStore(): H5SessionStore {
  return readJsonSidecar<H5SessionStore>(storePath(), {});
}

function slugOf(cwd: string): string | null {
  return readH5Config(cwd).slug;
}

function writeMapping(
  store: H5SessionStore,
  slug: string,
  instanceId: string,
  input: H5BindInput,
): H5SessionMapping {
  const instances = store[slug] ?? {};
  const mapping: H5SessionMapping = {
    sessionId: input.sessionId,
    sessionFile: input.sessionFile,
    lastActiveAt: input.lastActiveAt ?? Date.now(),
    source: input.source,
  };
  instances[instanceId] = mapping;
  store[slug] = instances;
  return mapping;
}

export function bindH5Session(
  slug: string,
  instanceId: string,
  input: H5BindInput,
  now: number = Date.now(),
): H5BindResult {
  const store = readStore();
  const instances = store[slug] ?? {};
  const takenOver: string[] = [];
  for (const [otherInstanceId, mapping] of Object.entries(instances)) {
    if (otherInstanceId === instanceId) continue;
    if (mapping.sessionId !== input.sessionId) continue;
    if (isH5InstanceActive(slug, otherInstanceId, now)) {
      return { ok: false, conflict: "session_in_use", instanceId: otherInstanceId };
    }
    takenOver.push(otherInstanceId);
  }
  for (const otherInstanceId of takenOver) delete instances[otherInstanceId];
  const mapping = writeMapping(store, slug, instanceId, input);
  writeJsonSidecar(storePath(), store);
  return { ok: true, mapping };
}

export function unbindH5Session(slug: string, instanceId: string): H5SessionMapping | null {
  const store = readStore();
  const mapping = store[slug]?.[instanceId];
  if (!mapping) return null;
  delete store[slug][instanceId];
  if (Object.keys(store[slug]).length === 0) delete store[slug];
  writeJsonSidecar(storePath(), store);
  return mapping;
}

export function boundInstanceOf(slug: string, sessionId: string): string | null {
  for (const [instanceId, mapping] of Object.entries(readStore()[slug] ?? {})) {
    if (mapping.sessionId === sessionId) return instanceId;
  }
  return null;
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
  const entry = writeMapping(store, slug, instanceId, {
    sessionId: mapping.sessionId,
    sessionFile: mapping.sessionFile,
    source: sessionSourceOf(mapping.source),
    ...(mapping.lastActiveAt === undefined ? {} : { lastActiveAt: mapping.lastActiveAt }),
  });
  writeJsonSidecar(storePath(), store);
  return entry;
}

export function listH5SessionInstances(slug: string): [string, H5SessionMapping][] {
  return Object.entries(readStore()[slug] ?? {});
}

export function listH5SessionMappings(): H5SessionBinding[] {
  const store = readStore();
  const entries: H5SessionBinding[] = [];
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
  return activeInstanceCount(slug);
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
