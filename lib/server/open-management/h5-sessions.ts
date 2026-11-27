import { dataPath } from "../data-dir";
import { readJsonSidecar, writeJsonSidecar } from "../json-sidecar";
import { readH5Config } from "../open-api/credentials";

const FILE_NAME = "open-management-h5-sessions.json";

type H5SessionInstance = {
  sessionId: string;
  sessionFile: string;
  lastActiveAt: number;
};

type H5SessionStore = Record<string, Record<string, H5SessionInstance>>;

function storePath(): string {
  return dataPath(FILE_NAME);
}

function readStore(): H5SessionStore {
  return readJsonSidecar<H5SessionStore>(storePath(), {});
}

export function activeH5SessionCount(cwd: string): number {
  const slug = readH5Config(cwd).slug;
  if (!slug) return 0;
  return Object.keys(readStore()[slug] ?? {}).length;
}

export function terminateH5Sessions(cwd: string): void {
  const slug = readH5Config(cwd).slug;
  if (!slug) return;
  const store = readStore();
  if (!store[slug]) return;
  delete store[slug];
  writeJsonSidecar(storePath(), store);
}
