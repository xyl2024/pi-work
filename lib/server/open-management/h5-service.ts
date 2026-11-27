import { existsSync } from "node:fs";
import {
  getRpcSession,
  startRpcSession,
  type AgentSessionWrapper,
  type StartRpcSessionOptions,
} from "../rpc-manager";
import { readConfig } from "../config";
import { basenameOf } from "../../shared/cwd-basename";
import { resolveH5ChannelBySlug } from "../open-api/credentials";
import { isModelAllowed, type H5Config, type ModelRef } from "../../shared/h5-config";
import type { MessageOrigin } from "../../shared/message-origin";
import {
  clearH5SessionInstances,
  h5SlugOf,
  listH5SessionInstances,
  readH5SessionMapping,
  writeH5SessionMapping,
} from "./h5-sessions";

export type H5Phase = "streaming" | "permission_gate" | null;

export type H5SessionKey = {
  slug: string;
  instanceId: string;
};

export type H5SessionInput = {
  key: H5SessionKey;
  cwd: string;
  config: H5Config;
};

export interface H5StatusSnapshot {
  running: boolean;
  phase: H5Phase;
  queuedFollowUps: number;
}

export type H5PermissionDecision = "allow_once" | "deny";

export interface H5Session {
  readonly sessionId?: string;
  dispatchPrompt(text: string): Promise<void>;
  followUp(text: string): Promise<void>;
  abort(): Promise<void>;
  setModel(model: ModelRef): Promise<void>;
  resolvePermission(toolCallId: string, decision: H5PermissionDecision): Promise<boolean>;
  status(): H5StatusSnapshot;
  waitTurnEnd(timeoutMs: number): Promise<boolean>;
}

export interface H5SessionPort {
  ensureSession(input: H5SessionInput): Promise<H5Session>;
  findSession(key: H5SessionKey): Promise<H5Session | null>;
}

const SESSION_SOURCE = "h5" as const;

export const H5_PERMISSION_GATE_TIMEOUT_MS = 60_000;

const IDLE_SNAPSHOT: H5StatusSnapshot = {
  running: false,
  phase: null,
  queuedFollowUps: 0,
};

type RpcThinkingLevel = NonNullable<StartRpcSessionOptions["thinkingLevel"]>;

function json(body: unknown, status: number): Response {
  return Response.json(body, { status });
}

function h5RuntimeOptions(config: H5Config): StartRpcSessionOptions {
  const model = config.allowedModels?.[0];
  return {
    permissionMode: config.permissionMode,
    permissionGateTimeoutMs: H5_PERMISSION_GATE_TIMEOUT_MS,
    persistToolSelection: true,
    ...(model ? { model: { provider: model.provider, modelId: model.modelId } } : {}),
    ...(config.thinkingLevel
      ? { thinkingLevel: config.thinkingLevel as RpcThinkingLevel }
      : {}),
  };
}

function h5Origin(cwd: string): MessageOrigin {
  const alias = readConfig().cwd_aliases[cwd];
  return { kind: "h5", cwd, name: alias ?? basenameOf(cwd) };
}

class RpcH5Session implements H5Session {
  constructor(
    private readonly wrapper: AgentSessionWrapper,
    readonly sessionId: string,
    private readonly cwd: string,
  ) {}

  private origin(): MessageOrigin {
    return h5Origin(this.cwd);
  }

  status(): H5StatusSnapshot {
    const running = this.wrapper.isRunning();
    if (!running) return IDLE_SNAPSHOT;
    const phase: H5Phase =
      this.wrapper.snapshotPendingGates().length > 0 ? "permission_gate" : "streaming";
    return { running, phase, queuedFollowUps: 0 };
  }

  async dispatchPrompt(text: string): Promise<void> {
    await this.wrapper.send({ type: "prompt", message: text, origin: this.origin() });
  }

  async followUp(text: string): Promise<void> {
    await this.wrapper.send({ type: "follow_up", message: text, origin: this.origin() });
  }

  async abort(): Promise<void> {
    await this.wrapper.send({ type: "abort" });
  }

  async setModel(model: ModelRef): Promise<void> {
    await this.wrapper.send({ type: "set_model", provider: model.provider, modelId: model.modelId });
  }

  async resolvePermission(
    toolCallId: string,
    decision: H5PermissionDecision,
  ): Promise<boolean> {
    const result = await this.wrapper.send({ type: "permission_decision", toolCallId, decision });
    return (result as { resolved?: boolean } | null)?.resolved === true;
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

class DormantH5Session implements H5Session {
  constructor(
    readonly sessionId: string,
    private readonly instance: H5SessionInput,
  ) {}

  status(): H5StatusSnapshot {
    return IDLE_SNAPSHOT;
  }

  private async wake(): Promise<H5Session> {
    return await rpcH5SessionPort.ensureSession(this.instance);
  }

  async dispatchPrompt(text: string): Promise<void> {
    await (await this.wake()).dispatchPrompt(text);
  }

  async followUp(text: string): Promise<void> {
    await (await this.wake()).followUp(text);
  }

  async abort(): Promise<void> {
    await (await this.wake()).abort();
  }

  async setModel(model: ModelRef): Promise<void> {
    await (await this.wake()).setModel(model);
  }

  async resolvePermission(): Promise<boolean> {
    return false;
  }

  async waitTurnEnd(): Promise<boolean> {
    return true;
  }
}

async function startH5RpcSession(
  sessionId: string,
  sessionFile: string,
  cwd: string,
  config: H5Config,
) {
  const started = await startRpcSession(
    sessionId,
    sessionFile,
    cwd,
    config.toolNames,
    SESSION_SOURCE,
    h5RuntimeOptions(config),
  );
  return started;
}

function liveSessionOf(input: H5SessionInput): H5Session | null {
  const mapping = readH5SessionMapping(input.key.slug, input.key.instanceId);
  if (!mapping) return null;
  const live = getRpcSession(mapping.sessionId);
  if (live?.isAlive()) return new RpcH5Session(live, mapping.sessionId, input.cwd);
  return null;
}

export const rpcH5SessionPort: H5SessionPort = {
  async ensureSession(input: H5SessionInput): Promise<H5Session> {
    const live = liveSessionOf(input);
    if (live) return live;
    const mapping = readH5SessionMapping(input.key.slug, input.key.instanceId);
    if (mapping && mapping.sessionFile && existsSync(mapping.sessionFile)) {
      const { session, realSessionId } = await startH5RpcSession(
        mapping.sessionId,
        mapping.sessionFile,
        input.cwd,
        input.config,
      );
      if (realSessionId !== mapping.sessionId) {
        writeH5SessionMapping(input.key.slug, input.key.instanceId, {
          sessionId: realSessionId,
          sessionFile: session.sessionFile ?? mapping.sessionFile,
        });
      }
      return new RpcH5Session(session, realSessionId, input.cwd);
    }
    const tempKey = `__h5__${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const { session, realSessionId } = await startH5RpcSession(tempKey, "", input.cwd, input.config);
    writeH5SessionMapping(input.key.slug, input.key.instanceId, {
      sessionId: realSessionId,
      sessionFile: session.sessionFile ?? "",
    });
    return new RpcH5Session(session, realSessionId, input.cwd);
  },

  async findSession(key: H5SessionKey): Promise<H5Session | null> {
    const resolved = resolveH5ChannelBySlug(key.slug);
    if (!resolved) return null;
    const input: H5SessionInput = { key, cwd: resolved.cwd, config: resolved.config };
    const live = liveSessionOf(input);
    if (live) return live;
    const mapping = readH5SessionMapping(key.slug, key.instanceId);
    return mapping ? new DormantH5Session(mapping.sessionId, input) : null;
  },
};

type H5Resolution = { cwd: string; config: H5Config };

function resolveSlug(slug: string): H5Resolution | null {
  return resolveH5ChannelBySlug(slug);
}

function instanceFromRequest(req: Request, body?: Record<string, unknown>): string | null {
  const fromQuery = new URL(req.url).searchParams.get("instance");
  if (fromQuery && fromQuery.trim()) return fromQuery.trim();
  const fromBody = body?.instance;
  if (typeof fromBody === "string" && fromBody.trim()) return fromBody.trim();
  return null;
}

async function readJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

export async function handleH5Prompt(
  req: Request,
  slug: string,
  port: H5SessionPort = rpcH5SessionPort,
): Promise<Response> {
  const resolved = resolveSlug(slug);
  if (!resolved) return json({ error: "not_found" }, 404);
  const body = await readJsonBody(req);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return json({ invalid_request: "body" }, 400);
  }
  const payload = body as Record<string, unknown>;
  const instanceId = instanceFromRequest(req, payload);
  if (!instanceId) return json({ invalid_request: "instance" }, 400);
  const prompt = payload.prompt;
  if (typeof prompt !== "string" || prompt.trim().length === 0) {
    return json({ invalid_request: "prompt" }, 400);
  }

  const key: H5SessionKey = { slug, instanceId };
  let session: H5Session;
  try {
    session = await port.ensureSession({ key, cwd: resolved.cwd, config: resolved.config });
  } catch {
    return json({ error: "session_start_failed" }, 500);
  }

  if (session.status().running) {
    try {
      await session.followUp(prompt);
    } catch {
      return json({ error: "dispatch_failed" }, 500);
    }
    return json({ dispatched: "follow_up" }, 202);
  }

  try {
    await session.dispatchPrompt(prompt);
  } catch {
    return json({ error: "dispatch_failed" }, 500);
  }
  return json({ dispatched: "prompt" }, 202);
}

export async function handleH5Status(
  req: Request,
  slug: string,
  port: H5SessionPort = rpcH5SessionPort,
): Promise<Response> {
  if (!resolveSlug(slug)) return json({ error: "not_found" }, 404);
  const instanceId = instanceFromRequest(req);
  if (!instanceId) return json({ invalid_request: "instance" }, 400);
  const session = await port.findSession({ slug, instanceId });
  if (!session) {
    return json({ ...IDLE_SNAPSHOT, sessionId: null }, 200);
  }
  return json({ ...session.status(), sessionId: session.sessionId ?? null }, 200);
}

export async function handleH5Abort(
  req: Request,
  slug: string,
  port: H5SessionPort = rpcH5SessionPort,
): Promise<Response> {
  if (!resolveSlug(slug)) return json({ error: "not_found" }, 404);
  const instanceId = instanceFromRequest(req);
  if (!instanceId) return json({ invalid_request: "instance" }, 400);
  const session = await port.findSession({ slug, instanceId });
  if (!session) return json({ aborted: false }, 200);
  await session.abort();
  return json({ aborted: true }, 200);
}

export async function handleH5SetModel(
  req: Request,
  slug: string,
  port: H5SessionPort = rpcH5SessionPort,
): Promise<Response> {
  const resolved = resolveSlug(slug);
  if (!resolved) return json({ error: "not_found" }, 404);
  const body = await readJsonBody(req);
  const payload = typeof body === "object" && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
  const instanceId = instanceFromRequest(req, payload);
  if (!instanceId) return json({ invalid_request: "instance" }, 400);
  const provider = typeof payload.provider === "string" ? payload.provider.trim() : "";
  const modelId = typeof payload.modelId === "string" ? payload.modelId.trim() : "";
  const model = { provider, modelId };
  if (!provider || !modelId || !isModelAllowed(resolved.config.allowedModels, model)) {
    return json({ invalid_request: "model" }, 400);
  }
  const session = await port.findSession({ slug, instanceId });
  if (!session) return json({ error: "no_session" }, 404);
  await session.setModel(model);
  return json({ model }, 200);
}

export async function handleH5Permission(
  req: Request,
  slug: string,
  port: H5SessionPort = rpcH5SessionPort,
): Promise<Response> {
  if (!resolveSlug(slug)) return json({ error: "not_found" }, 404);
  const body = await readJsonBody(req);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return json({ invalid_request: "body" }, 400);
  }
  const payload = body as Record<string, unknown>;
  const instanceId = instanceFromRequest(req, payload);
  if (!instanceId) return json({ invalid_request: "instance" }, 400);
  const toolCallId = payload.toolCallId;
  if (typeof toolCallId !== "string" || toolCallId.trim().length === 0) {
    return json({ invalid_request: "toolCallId" }, 400);
  }
  const decision = payload.decision;
  if (decision !== "allow_once" && decision !== "deny") {
    return json({ invalid_request: "decision" }, 400);
  }
  const session = await port.findSession({ slug, instanceId });
  if (!session) return json({ error: "not_found" }, 404);
  const resolved = await session.resolvePermission(toolCallId, decision);
  return json({ resolved }, 200);
}

export function rejectPendingH5Permissions(wrapper: AgentSessionWrapper): void {
  wrapper.gates.invalidatePermissions();
}

export function activeH5SessionKeys(cwd: string): H5SessionKey[] {
  const slug = h5SlugOf(cwd);
  if (!slug) return [];
  return listH5SessionInstances(slug).map(([instanceId]) => ({ slug, instanceId }));
}

export function terminateH5Sessions(cwd: string): void {
  const slug = h5SlugOf(cwd);
  if (!slug) return;
  for (const [, mapping] of listH5SessionInstances(slug)) {
    const live = getRpcSession(mapping.sessionId);
    if (live?.isAlive()) live.destroy();
  }
  clearH5SessionInstances(slug);
}
