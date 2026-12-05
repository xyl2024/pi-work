import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { dataPath } from "./data-dir";
import { directorySignature } from "./dir-signature";
import {
  DEFAULT_SANDBOX_POLICY,
  isSandboxPolicy,
  parseSandboxPolicy,
  sameSandboxPolicy,
  type SandboxPolicy,
} from "../shared/sandbox-policy";

const DIR_NAME = "session-permission-mode";
const SAFE_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;

function getDir(): string {
  return dataPath(DIR_NAME);
}

function ensureDir(): string {
  const dir = getDir();
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function safeIdOrNull(sessionId: string): string | null {
  if (typeof sessionId !== "string" || sessionId.length < 4) return null;
  return SAFE_ID_RE.test(sessionId) ? sessionId : null;
}

export function writeSessionSandboxPolicy(sessionId: string, policy: SandboxPolicy): boolean {
  const id = safeIdOrNull(sessionId);
  if (id === null || !isSandboxPolicy(policy)) return false;
  const dir = ensureDir();
  const target = join(dir, `${id}.json`);
  const tmp = join(dir, `${id}.json.${process.pid}.tmp`);
  const payload = JSON.stringify(
    { mode: policy.mode, approval: policy.approval, updatedAt: new Date().toISOString() },
    null,
    2,
  ) + "\n";
  try {
    writeFileSync(tmp, payload, "utf8");
    renameSync(tmp, target);
    invalidateSessionSandboxPoliciesCache();
    return true;
  } catch {
    try {
      unlinkSync(tmp);
    } catch {
    }
    return false;
  }
}

export function readSessionSandboxPolicy(sessionId: string): SandboxPolicy {
  const id = safeIdOrNull(sessionId);
  if (id === null) return { ...DEFAULT_SANDBOX_POLICY };
  try {
    return parseSandboxPolicy(JSON.parse(readFileSync(join(getDir(), `${id}.json`), "utf8")));
  } catch {
    return { ...DEFAULT_SANDBOX_POLICY };
  }
}

interface SandboxPoliciesCache {
  signature: string;
  policies: Record<string, SandboxPolicy>;
}

declare global {
  var __piSessionSandboxPoliciesCache: SandboxPoliciesCache | undefined;
}

export function invalidateSessionSandboxPoliciesCache(): void {
  globalThis.__piSessionSandboxPoliciesCache = undefined;
}

export function readSessionSandboxPolicies(): Record<string, SandboxPolicy> {
  const signature = directorySignature(getDir());
  const cached = globalThis.__piSessionSandboxPoliciesCache;
  if (cached && signature !== null && cached.signature === signature) return cached.policies;

  const out: Record<string, SandboxPolicy> = {};
  let entries: string[];
  try {
    entries = readdirSync(getDir());
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    const sessionId = entry.slice(0, -".json".length);
    if (safeIdOrNull(sessionId) === null) continue;
    const policy = readSessionSandboxPolicy(sessionId);
    if (!sameSandboxPolicy(policy, DEFAULT_SANDBOX_POLICY)) out[sessionId] = policy;
  }
  if (signature !== null) globalThis.__piSessionSandboxPoliciesCache = { signature, policies: out };
  return out;
}

export function deleteSessionSandboxPolicy(sessionId: string): void {
  const id = safeIdOrNull(sessionId);
  if (id === null) return;
  try {
    unlinkSync(join(getDir(), `${id}.json`));
    invalidateSessionSandboxPoliciesCache();
  } catch {
  }
}
