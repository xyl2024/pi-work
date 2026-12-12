import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { TEST_BASE_URL } from "../config";

export type Json = Record<string, unknown>;

let authCookie: string | null = null;

export async function getAuthCookie(): Promise<string> {
  if (authCookie) return authCookie;
  const res = await fetch(`${TEST_BASE_URL}/api/auth/session/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "admin" }),
  });
  if (res.status !== 200) {
    throw new Error(`test login failed with HTTP ${res.status}`);
  }
  const setCookie = res.headers.get("set-cookie") ?? "";
  const start = setCookie.indexOf("=");
  authCookie =
    start === -1 ? "" : setCookie.slice(start + 1, setCookie.indexOf(";") === -1 ? undefined : setCookie.indexOf(";"));
  if (!authCookie) throw new Error("test login did not set a cookie");
  return authCookie;
}

export async function authedInit(init?: RequestInit): Promise<RequestInit> {
  return {
    ...init,
    headers: {
      ...(init?.headers as Record<string, string> | undefined),
      cookie: `pi-work-auth=${await getAuthCookie()}`,
    },
  };
}

export async function api(path: string, init?: RequestInit): Promise<{ status: number; body: Json; res: Response }> {
  const { headers, ...rest } = await authedInit(init);
  const res = await fetch(`${TEST_BASE_URL}${path}`, {
    ...rest,
    headers: {
      "content-type": "application/json",
      ...(headers as Record<string, string>),
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
  const body = (await res.json().catch(() => ({}))) as Json;
  return { status: res.status, body, res };
}

export function uniqueId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function expectOk(status: number, body: Json): void {
  if (status !== 200) {
    throw new Error(`expected 200, got ${status}: ${JSON.stringify(body).slice(0, 300)}`);
  }
}

function holderAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function acquireLock(lockPath: string, timeoutMs = 600_000): Promise<() => void> {
  const started = Date.now();
  for (;;) {
    try {
      writeFileSync(lockPath, String(process.pid), { flag: "wx" });
      return () => rmSync(lockPath, { force: true });
    } catch (error) {
      if ((error as { code?: string }).code !== "EEXIST") throw error;
      const holder = Number.parseInt(readFileSync(lockPath, "utf8").trim(), 10);
      if (!Number.isInteger(holder) || !holderAlive(holder)) {
        rmSync(lockPath, { force: true });
        continue;
      }
      if (Date.now() - started > timeoutMs) {
        throw new Error(`timed out waiting for lock ${lockPath} held by pid ${holder}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}
