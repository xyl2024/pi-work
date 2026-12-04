import { existsSync } from "node:fs";
import { dataPath } from "../data-dir";
import { readOpenApiExecutionConfig } from "./credentials";
import { resolveBearerCwd } from "./credentials";
import type { OpenApiExecutionConfig } from "../../shared/open-api-execution-config";
import { readJsonSidecar, writeJsonSidecar } from "../json-sidecar";
import { getRpcSession, startRpcSession, type StartRpcSessionOptions } from "../rpc-manager";
import type { SessionRuntime } from "../../shared/session-runtime";
import { extractMessageText } from "../../shared/message-content";
import type { MessageOrigin } from "../../shared/message-origin";
import { basenameOf } from "../../shared/cwd-basename";
import { readConfig } from "../config";
import type { AgentMessageStateLike, ContextUsage } from "../pi-types";

type OpenApiRuntime = SessionRuntime & {
  inner: {
    isCompacting: boolean;
    agent?: { state?: { messages?: AgentMessageStateLike[] } };
  };
};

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
  status(): OpenApiStatusSnapshot;
  waitTurnEnd(timeoutMs: number): Promise<boolean>;
}

export interface OpenApiSessionPort {
  ensureSession(cwd: string): Promise<OpenApiSession>;
  findSession(cwd: string): Promise<OpenApiSession | null>;
}

export const QUEUE_TIMEOUT_MS = 10 * 60 * 1000;

export interface OpenApiPromptOptions {
  queueTimeoutMs?: number;
}

const IDLE_STATUS: OpenApiStatusSnapshot = {
  isRunning: false,
  phase: null,
  lastAssistantMessage: null,
  contextUsage: null,
};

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

function enqueueFollowUp(
  session: OpenApiSession,
  prompt: string,
  settle: (res: Response) => void,
  timeoutMs: number,
): void {
  const queue = queueOf(session);
  queue.entries.push({ prompt, deadline: Date.now() + timeoutMs, settle });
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
  options: OpenApiPromptOptions = {},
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

  const snapshot = session.status();
  if (!snapshot.isRunning) {
    try {
      await session.dispatchPrompt(parsed.prompt);
    } catch {
      return json({ error: "dispatch_failed" }, 500);
    }
    return json({ dispatched: "prompt" }, 202);
  }
  if (snapshot.phase === "streaming" && parsed.mode === "steer") {
    await session.steer(parsed.prompt);
    return json({ dispatched: "steer" }, 202);
  }
  return new Promise<Response>((resolve) => {
    enqueueFollowUp(session, parsed.prompt, resolve, options.queueTimeoutMs ?? QUEUE_TIMEOUT_MS);
  });
}

export async function handleOpenApiStatus(
  req: Request,
  port: OpenApiSessionPort = rpcOpenApiPort,
): Promise<Response> {
  const cwd = resolveBearerCwd(req);
  if (!cwd) return json({ error: "unauthorized" }, 401);
  const session = await port.findSession(cwd);
  if (!session) return json(IDLE_STATUS, 200);
  return json(session.status(), 200);
}

export async function handleOpenApiAbort(
  req: Request,
  port: OpenApiSessionPort = rpcOpenApiPort,
): Promise<Response> {
  const cwd = resolveBearerCwd(req);
  if (!cwd) return json({ error: "unauthorized" }, 401);
  const session = await port.findSession(cwd);
  if (!session) return json({ aborted: false }, 200);
  await session.abort();
  return json({ aborted: true }, 200);
}

const SESSION_STORE_FILE = "open-api-sessions.json";

type OpenApiSessionMapping = {
  sessionId: string;
  sessionFile: string;
};

type OpenApiSessionStore = Record<string, OpenApiSessionMapping>;

function sessionStorePath(): string {
  return dataPath(SESSION_STORE_FILE);
}

function readSessionStore(): OpenApiSessionStore {
  return readJsonSidecar<OpenApiSessionStore>(sessionStorePath(), {});
}

function writeSessionMapping(cwd: string, mapping: OpenApiSessionMapping): void {
  const store = readSessionStore();
  store[cwd] = mapping;
  writeJsonSidecar(sessionStorePath(), store);
}

const SESSION_SOURCE = "scheduled" as const;

type RpcThinkingLevel = NonNullable<StartRpcSessionOptions["thinkingLevel"]>;

function startOpenApiSession(
  sessionId: string,
  sessionFile: string,
  cwd: string,
  config: OpenApiExecutionConfig,
) {
  return startRpcSession(
    sessionId,
    sessionFile,
    cwd,
    config.toolNames ?? undefined,
    SESSION_SOURCE,
    {
      permissionMode: config.permissionMode,
      ...(config.model ? { model: config.model } : {}),
      ...(config.thinkingLevel
        ? { thinkingLevel: config.thinkingLevel as RpcThinkingLevel }
        : {}),
    },
  );
}

export interface OpenApiActiveSessionSnapshot {
  running: boolean;
  phase: OpenApiPhase;
}

export function activeOpenApiSession(cwd: string): OpenApiActiveSessionSnapshot | null {
  const session = liveSessionOf(cwd);
  if (!session) return null;
  const snapshot = session.status();
  return { running: snapshot.isRunning, phase: snapshot.phase };
}

export function terminateOpenApiSession(cwd: string): void {
  const store = readSessionStore();
  const mapping = store[cwd];
  if (!mapping) return;
  const live = getRpcSession(mapping.sessionId);
  if (live?.isAlive()) live.destroy();
  delete store[cwd];
  writeJsonSidecar(sessionStorePath(), store);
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

function openApiRuntimeOf(session: SessionRuntime): OpenApiRuntime {
  return session as OpenApiRuntime;
}

function openApiOrigin(cwd: string): MessageOrigin {
  const alias = readConfig().cwd_aliases[cwd];
  return { kind: "open-api", cwd, name: alias ?? basenameOf(cwd) };
}

class RpcOpenApiSession implements OpenApiSession {
  constructor(
    private readonly wrapper: OpenApiRuntime,
    private readonly cwd: string,
  ) {}

  private origin(): MessageOrigin {
    return openApiOrigin(this.cwd);
  }

  private gatesPending(): boolean {
    return this.wrapper.snapshotPendingGates().length > 0;
  }

  status(): OpenApiStatusSnapshot {
    const isRunning = this.wrapper.isRunning();
    const phase: OpenApiPhase = !isRunning
      ? null
      : this.gatesPending()
        ? "permission_gate"
        : this.wrapper.inner.isCompacting
          ? "compacting"
          : "streaming";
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
    await this.wrapper.send({ type: "prompt", message: text, origin: this.origin() });
  }

  async steer(text: string): Promise<void> {
    await this.wrapper.send({ type: "steer", message: text, origin: this.origin() });
  }

  async followUp(text: string): Promise<void> {
    await this.wrapper.send({ type: "follow_up", message: text, origin: this.origin() });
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

function liveSessionOf(cwd: string): RpcOpenApiSession | null {
  const mapping = readSessionStore()[cwd];
  if (!mapping) return null;
  const live = getRpcSession(mapping.sessionId);
  if (live?.isAlive()) return new RpcOpenApiSession(openApiRuntimeOf(live), cwd);
  return null;
}

export const rpcOpenApiPort: OpenApiSessionPort = {
  async findSession(cwd: string): Promise<OpenApiSession | null> {
    return liveSessionOf(cwd);
  },

  async ensureSession(cwd: string): Promise<OpenApiSession> {
    const live = liveSessionOf(cwd);
    if (live) return live;
    const config = readOpenApiExecutionConfig(cwd);
    const mapping = readSessionStore()[cwd];
    if (mapping?.sessionFile && existsSync(mapping.sessionFile)) {
      const { session } = await startOpenApiSession(mapping.sessionId, mapping.sessionFile, cwd, config);
      return new RpcOpenApiSession(openApiRuntimeOf(session), cwd);
    }
    const tempKey = `__open_api__${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const { session, realSessionId } = await startOpenApiSession(tempKey, "", cwd, config);
    writeSessionMapping(cwd, {
      sessionId: realSessionId,
      sessionFile: session.sessionFile ?? "",
    });
    return new RpcOpenApiSession(openApiRuntimeOf(session), cwd);
  },
};
