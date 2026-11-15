import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { dataPath } from "../data-dir";
import { resolveBearerCwd } from "./credentials";
import { getRpcSession, startRpcSession, type AgentSessionWrapper } from "../rpc-manager";
import { extractMessageText } from "../../shared/message-content";
import type { ContextUsage } from "../pi-types";

export type OpenApiPhase = "streaming" | "compacting" | "permission_gate" | null;

export interface OpenApiLastAssistantMessage {
  text: string;
  stopReason: string | null;
  error: string | null;
}

export interface OpenApiStatusSnapshot {
  isRunning: boolean;
  phase: OpenApiPhase;
  lastAssistantMessage: OpenApiLastAssistantMessage | null;
  contextUsage: {
    percent: number | null;
    contextWindow: number;
    tokens: number | null;
  } | null;
}

export interface OpenApiSession {
  dispatchPrompt(text: string): Promise<void>;
  steer(text: string): Promise<void>;
  followUp(text: string): Promise<void>;
  abort(): Promise<void>;
  state(): { isRunning: boolean; phase: OpenApiPhase };
  status(): OpenApiStatusSnapshot;
  waitTurnEnd(timeoutMs: number): Promise<boolean>;
}

export interface OpenApiSessionPort {
  ensureSession(cwd: string): Promise<OpenApiSession>;
}

const QUEUE_TIMEOUT_MS_ENV = "PI_WORK_OPEN_API_QUEUE_TIMEOUT_MS";
const DEFAULT_QUEUE_TIMEOUT_MS = 10 * 60 * 1000;

function queueTimeoutMs(): number {
  const raw = process.env[QUEUE_TIMEOUT_MS_ENV];
  if (!raw) return DEFAULT_QUEUE_TIMEOUT_MS;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_QUEUE_TIMEOUT_MS;
}

function json(body: unknown, status: number): Response {
  return Response.json(body, { status });
}

type QueueEntry = {
  prompt: string;
  deadline: number;
  settle: (res: Response) => void;
};

type QueueState = {
  entries: QueueEntry[];
  pumping: boolean;
};

const queues = new WeakMap<OpenApiSession, QueueState>();

function queueOf(session: OpenApiSession): QueueState {
  let queue = queues.get(session);
  if (!queue) {
    queue = { entries: [], pumping: false };
    queues.set(session, queue);
  }
  return queue;
}

async function pump(session: OpenApiSession): Promise<void> {
  const queue = queueOf(session);
  if (queue.pumping) return;
  queue.pumping = true;
  try {
    while (queue.entries.length > 0) {
      const head = queue.entries[0];
      const remaining = head.deadline - Date.now();
      if (remaining <= 0) {
        queue.entries.shift();
        head.settle(json({ error: "queue_timeout" }, 504));
        continue;
      }
      const ended = await session.waitTurnEnd(remaining);
      if (!ended) {
        queue.entries.shift();
        head.settle(json({ error: "queue_timeout" }, 504));
        continue;
      }
      queue.entries.shift();
      await session.followUp(head.prompt);
      head.settle(json({ dispatched: "follow_up" }, 202));
    }
  } finally {
    queue.pumping = false;
  }
}

function enqueueFollowUp(session: OpenApiSession, prompt: string, settle: (res: Response) => void): void {
  const queue = queueOf(session);
  queue.entries.push({ prompt, deadline: Date.now() + queueTimeoutMs(), settle });
  void pump(session);
}

async function parsePromptBody(req: Request): Promise<{ prompt: string; mode: "steer" | "follow_up" } | null> {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const { prompt, mode } = parsed as { prompt?: unknown; mode?: unknown };
  if (typeof prompt !== "string" || prompt.trim().length === 0) return null;
  if (mode !== undefined && mode !== "steer" && mode !== "follow_up") return null;
  return { prompt, mode: mode === "follow_up" ? "follow_up" : "steer" };
}

export async function handleOpenApiPrompt(
  req: Request,
  port: OpenApiSessionPort = rpcOpenApiPort,
): Promise<Response> {
  const cwd = resolveBearerCwd(req);
  if (!cwd) return json({ error: "unauthorized" }, 401);
  const parsed = await parsePromptBody(req);
  if (!parsed) return json({ error: "invalid_request" }, 400);

  let session: OpenApiSession;
  try {
    session = await port.ensureSession(cwd);
  } catch {
    return json({ error: "session_start_failed" }, 500);
  }

  const { isRunning, phase } = session.state();
  if (!isRunning) {
    void session.dispatchPrompt(parsed.prompt);
    return json({ dispatched: "prompt" }, 202);
  }
  if (phase === "streaming" && parsed.mode === "steer") {
    await session.steer(parsed.prompt);
    return json({ dispatched: "steer" }, 202);
  }
  return new Promise<Response>((resolve) => {
    enqueueFollowUp(session, parsed.prompt, resolve);
  });
}

export async function handleOpenApiStatus(
  req: Request,
  port: OpenApiSessionPort = rpcOpenApiPort,
): Promise<Response> {
  const cwd = resolveBearerCwd(req);
  if (!cwd) return json({ error: "unauthorized" }, 401);
  let session: OpenApiSession;
  try {
    session = await port.ensureSession(cwd);
  } catch {
    return json({ error: "session_start_failed" }, 500);
  }
  return json(session.status(), 200);
}

export async function handleOpenApiAbort(
  req: Request,
  port: OpenApiSessionPort = rpcOpenApiPort,
): Promise<Response> {
  const cwd = resolveBearerCwd(req);
  if (!cwd) return json({ error: "unauthorized" }, 401);
  let session: OpenApiSession;
  try {
    session = await port.ensureSession(cwd);
  } catch {
    return json({ error: "session_start_failed" }, 500);
  }
  await session.abort();
  return json({ aborted: true }, 200);
}

const SESSION_STORE_FILE = "open-api-sessions.json";

type OpenApiSessionMapping = {
  sessionId: string;
  sessionFile: string;
};

type OpenApiSessionStore = Record<string, OpenApiSessionMapping>;

function readSessionStore(): OpenApiSessionStore {
  const file = dataPath(SESSION_STORE_FILE);
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as OpenApiSessionStore;
  } catch {
    return {};
  }
}

function writeSessionMapping(cwd: string, mapping: OpenApiSessionMapping): void {
  const file = dataPath(SESSION_STORE_FILE);
  const store = readSessionStore();
  store[cwd] = mapping;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(store, null, 2) + "\n", "utf8");
}

type AssistantStateMessage = {
  stopReason?: unknown;
  errorMessage?: unknown;
};

function stopReasonOf(message: unknown): string | null {
  const value = (message as AssistantStateMessage).stopReason;
  return typeof value === "string" ? value : null;
}

function errorMessageOf(message: unknown): string | null {
  const value = (message as AssistantStateMessage).errorMessage;
  return typeof value === "string" ? value : null;
}

class RpcOpenApiSession implements OpenApiSession {
  constructor(private readonly wrapper: AgentSessionWrapper) {}

  private gatesPending(): boolean {
    return this.wrapper.snapshotPendingGates().length > 0;
  }

  state(): { isRunning: boolean; phase: OpenApiPhase } {
    if (!this.wrapper.isRunning()) return { isRunning: false, phase: null };
    if (this.gatesPending()) return { isRunning: true, phase: "permission_gate" };
    if (this.wrapper.inner.isCompacting) return { isRunning: true, phase: "compacting" };
    return { isRunning: true, phase: "streaming" };
  }

  status(): OpenApiStatusSnapshot {
    const { isRunning, phase } = this.state();
    const messages = this.wrapper.inner.agent?.state?.messages ?? [];
    const lastAssistant = [...messages].reverse().find(
      (message) => !!message && typeof message === "object" && message.role === "assistant",
    );
    const usage: ContextUsage | undefined = this.wrapper.getContextUsage();
    return {
      isRunning,
      phase,
      lastAssistantMessage: lastAssistant
        ? {
            text: extractMessageText(lastAssistant as Parameters<typeof extractMessageText>[0]),
            stopReason: stopReasonOf(lastAssistant),
            error: errorMessageOf(lastAssistant),
          }
        : null,
      contextUsage: usage
        ? { percent: usage.percent, contextWindow: usage.contextWindow, tokens: usage.tokens }
        : null,
    };
  }

  async dispatchPrompt(text: string): Promise<void> {
    try {
      await this.wrapper.send({ type: "prompt", message: text });
    } catch {
      return;
    }
  }

  async steer(text: string): Promise<void> {
    await this.wrapper.send({ type: "steer", message: text });
  }

  async followUp(text: string): Promise<void> {
    await this.wrapper.send({ type: "follow_up", message: text });
  }

  async abort(): Promise<void> {
    await this.wrapper.send({ type: "abort" });
  }

  async waitTurnEnd(timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (!this.wrapper.isRunning()) return true;
      const sleepMs = Math.min(200, Math.max(1, deadline - Date.now()));
      await new Promise((resolve) => setTimeout(resolve, sleepMs));
    }
    return !this.wrapper.isRunning();
  }
}

export const rpcOpenApiPort: OpenApiSessionPort = {
  async ensureSession(cwd: string): Promise<OpenApiSession> {
    const mapping = readSessionStore()[cwd];
    if (mapping) {
      const live = getRpcSession(mapping.sessionId);
      if (live?.isAlive()) return new RpcOpenApiSession(live);
      if (mapping.sessionFile && existsSync(mapping.sessionFile)) {
        const { session } = await startRpcSession(
          mapping.sessionId,
          mapping.sessionFile,
          cwd,
          undefined,
          "scheduled",
          { permissionMode: "full_access" },
        );
        return new RpcOpenApiSession(session);
      }
    }
    const tempKey = `__open_api__${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const { session, realSessionId } = await startRpcSession(
      tempKey,
      "",
      cwd,
      undefined,
      "scheduled",
      { permissionMode: "full_access" },
    );
    writeSessionMapping(cwd, {
      sessionId: realSessionId,
      sessionFile: session.sessionFile ?? "",
    });
    return new RpcOpenApiSession(session);
  },
};
