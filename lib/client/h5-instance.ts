import { h5PresenceFromRegister, type H5PresenceStatus } from "@/lib/shared/h5-blockage";
import { getLocalStorage } from "./local-storage";

const PREFIX = "pi-work:h5";

function instanceStorageKey(slug: string): string {
  return `${PREFIX}:${slug}:instance`;
}

function createInstanceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `inst-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function readH5InstanceId(slug: string): string {
  const storage = getLocalStorage();
  const existing = storage?.getItem(instanceStorageKey(slug));
  if (existing) return existing;
  const created = createInstanceId();
  storage?.setItem(instanceStorageKey(slug), created);
  return created;
}

function instancePath(slug: string): string {
  return `/api/h5/${encodeURIComponent(slug)}/instance`;
}

export async function registerH5Presence(
  slug: string,
  instanceId: string,
): Promise<H5PresenceStatus> {
  try {
    const res = await fetch(instancePath(slug), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceId }),
      cache: "no-store",
    });
    if (res.ok) return "active";
    const body = (await res.json().catch(() => ({}))) as { error?: unknown };
    const code = typeof body.error === "string" ? body.error : null;
    return h5PresenceFromRegister(false, code);
  } catch {
    return "active";
  }
}

export function releaseH5Presence(slug: string, instanceId: string): void {
  try {
    void fetch(instancePath(slug), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceId, action: "release" }),
      keepalive: true,
    });
  } catch {
  }
}
