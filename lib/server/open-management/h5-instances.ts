import { dataPath } from "../data-dir";
import { readJsonSidecar, writeJsonSidecar } from "../json-sidecar";
import { H5_MAX_ACTIVE_INSTANCES, H5_PRESENCE_TTL_MS } from "../../shared/h5-limits";

const FILE_NAME = "open-management-h5-instances.json";

type PresenceStore = Record<string, Record<string, number>>;

export type H5InstanceRegistration = {
  ok: boolean;
  active: number;
};

function storePath(): string {
  return dataPath(FILE_NAME);
}

function readStore(): PresenceStore {
  return readJsonSidecar<PresenceStore>(storePath(), {});
}

function writeStore(store: PresenceStore): void {
  writeJsonSidecar(storePath(), store);
}

function liveInstances(instances: Record<string, number> | undefined, now: number): [string, number][] {
  if (!instances) return [];
  return Object.entries(instances).filter(([, seenAt]) => now - seenAt < H5_PRESENCE_TTL_MS);
}

function saveInstances(store: PresenceStore, slug: string, entries: [string, number][]): void {
  if (entries.length === 0) {
    if (!store[slug]) return;
    delete store[slug];
  } else {
    store[slug] = Object.fromEntries(entries);
  }
  writeStore(store);
}

export function registerH5Instance(
  slug: string,
  instanceId: string,
  now: number = Date.now(),
): H5InstanceRegistration {
  const store = readStore();
  const entries = liveInstances(store[slug], now);
  const known = entries.some(([id]) => id === instanceId);
  if (!known && entries.length >= H5_MAX_ACTIVE_INSTANCES) {
    return { ok: false, active: entries.length };
  }
  const next: [string, number][] = entries.filter(([id]) => id !== instanceId);
  next.push([instanceId, now]);
  saveInstances(store, slug, next);
  return { ok: true, active: next.length };
}

export function touchH5Instance(slug: string, instanceId: string, now: number = Date.now()): void {
  registerH5Instance(slug, instanceId, now);
}

export function releaseH5Instance(slug: string, instanceId: string): void {
  const store = readStore();
  const entries = liveInstances(store[slug], Date.now());
  if (!entries.some(([id]) => id === instanceId)) return;
  saveInstances(
    store,
    slug,
    entries.filter(([id]) => id !== instanceId),
  );
}

export function activeH5InstanceCount(slug: string, now: number = Date.now()): number {
  return liveInstances(readStore()[slug], now).length;
}

export function isH5InstanceActive(
  slug: string,
  instanceId: string,
  now: number = Date.now(),
): boolean {
  return liveInstances(readStore()[slug], now).some(([id]) => id === instanceId);
}

export function clearH5Instances(slug: string): void {
  const store = readStore();
  if (!store[slug]) return;
  delete store[slug];
  writeStore(store);
}
