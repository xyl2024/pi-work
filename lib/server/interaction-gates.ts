import type { SessionEvent } from "../shared/session-events";
import {
  DEFAULT_SANDBOX_POLICY,
  type SandboxPolicy,
} from "../shared/sandbox-policy";
import { createLogger } from "./logger";

const log = createLogger("interaction-gates");

const PERMISSION_DECISIONS = ["allowed_once", "rejected", "cancelled", "unavailable"] as const;

export type PermissionDecision = (typeof PERMISSION_DECISIONS)[number];

export function isPermissionDecision(value: unknown): value is PermissionDecision {
  return (
    typeof value === "string" && (PERMISSION_DECISIONS as readonly string[]).includes(value)
  );
}

export interface PermissionGateRequest {
  toolCallId: string;
  rule: string;
  command: string;
  what: string;
  deniedSubject?: string;
  targetMode?: string;
  justification?: string;
  timeoutMs: number | null;
  signal?: AbortSignal;
}

export type GateAuditEntry =
  | {
      phase: "asked";
      requestId: string;
      targetMode: string | null;
      justification: string | null;
    }
  | {
      phase: "decided";
      requestId: string;
      decision: PermissionDecision;
      targetMode: string | null;
      justification: string | null;
    };

export type GateOutcome =
  | { decision: "allow" }
  | { decision: "deny"; reason: string };

export interface InteractionGatesOptions {
  emit: (event: SessionEvent) => void;
  sandboxPolicy?: () => SandboxPolicy;
  unattended?: () => boolean;
  audit?: (entry: GateAuditEntry) => void;
}

interface GateContext {
  targetMode: string | null;
  justification: string | null;
}

interface PendingGate {
  promise: Promise<PermissionDecision>;
  settle(decision: PermissionDecision): void;
  event: SessionEvent;
  context: GateContext;
  deadline: ReturnType<typeof setTimeout> | null;
  signal: AbortSignal | null;
  onAbort: (() => void) | null;
}

export class InteractionGates {
  private readonly pending = new Map<string, PendingGate>();

  constructor(private readonly options: InteractionGatesOptions) {}

  async runPermissionGate(request: PermissionGateRequest): Promise<GateOutcome> {
    const policy = this.currentPolicy();
    if (policy.approval === "never") {
      return { decision: "deny", reason: neverAsksReason(request) };
    }
    if (this.isUnattended()) {
      return { decision: "deny", reason: this.noApproverOutcome(request) };
    }
    const decision = await this.openGate(request);
    if (decision === "allowed_once") return { decision: "allow" };
    return { decision: "deny", reason: denialReason(request, decision) };
  }

  private noApproverOutcome(request: PermissionGateRequest): string {
    const context: GateContext = {
      targetMode: request.targetMode ?? null,
      justification: request.justification ?? null,
    };
    this.audit({ phase: "asked", requestId: request.toolCallId, ...context });
    this.audit({
      phase: "decided",
      requestId: request.toolCallId,
      decision: "unavailable",
      ...context,
    });
    log.info("gate refused for want of an approver", { toolCallId: request.toolCallId });
    return noApproverReason(request);
  }

  resolvePermission(toolCallId: string, payload: unknown): boolean {
    const gate = this.takeGate(toolCallId);
    if (!gate) return false;
    this.settleGate(toolCallId, gate, isPermissionDecision(payload) ? payload : "unavailable");
    return true;
  }

  snapshot(): SessionEvent[] {
    return [...this.pending.values()].map((gate) => ({ ...gate.event }));
  }

  invalidatePermissions(): void {
    this.settleAll("unavailable", "pending permission denied on disconnect");
  }

  denyPending(): void {
    this.settleAll("unavailable", "pending permission denied by an interrupting steer");
  }

  invalidateAll(): void {
    this.settleAll("unavailable", "pending permission settled by teardown");
  }

  private currentPolicy(): SandboxPolicy {
    try {
      return this.options.sandboxPolicy?.() ?? DEFAULT_SANDBOX_POLICY;
    } catch {
      return { ...DEFAULT_SANDBOX_POLICY, approval: "never" };
    }
  }

  private isUnattended(): boolean {
    try {
      return this.options.unattended?.() === true;
    } catch {
      return true;
    }
  }

  private settleAll(decision: PermissionDecision, message: string): void {
    for (const toolCallId of [...this.pending.keys()]) {
      const gate = this.takeGate(toolCallId);
      if (!gate) continue;
      this.settleGate(toolCallId, gate, decision);
      log.info(message, { toolCallId });
    }
  }

  private settleGate(toolCallId: string, gate: PendingGate, decision: PermissionDecision): void {
    gate.settle(decision);
    this.audit({ phase: "decided", requestId: toolCallId, decision, ...gate.context });
    log.info("permission resolved", { toolCallId, decision });
  }

  private audit(entry: GateAuditEntry): void {
    try {
      if (this.options.audit) {
        this.options.audit(entry);
        return;
      }
      const { phase, ...fields } = entry;
      log.info(`permission ${phase}`, fields);
    } catch (error) {
      log.warn("gate audit sink failed", { error: String(error) });
    }
  }

  private openGate(request: PermissionGateRequest): Promise<PermissionDecision> {
    const existing = this.pending.get(request.toolCallId);
    if (existing) return existing.promise;

    const context: GateContext = {
      targetMode: request.targetMode ?? null,
      justification: request.justification ?? null,
    };

    let resolveWait!: (decision: PermissionDecision) => void;
    const promise = new Promise<PermissionDecision>((resolve) => {
      resolveWait = resolve;
    });
    const gate: PendingGate = {
      promise,
      settle: resolveWait,
      event: {
        type: "permission_request",
        toolCallId: request.toolCallId,
        ruleName: request.rule,
        command: request.command,
        ...(context.targetMode ? { targetMode: context.targetMode } : {}),
        ...(context.justification ? { justification: context.justification } : {}),
      },
      context,
      deadline: null,
      signal: request.signal ?? null,
      onAbort: null,
    };
    this.pending.set(request.toolCallId, gate);

    if (request.signal?.aborted) {
      const taken = this.takeGate(request.toolCallId);
      if (taken) this.settleGate(request.toolCallId, taken, "cancelled");
      return promise;
    }

    const signal = request.signal;
    if (signal) {
      const onAbort = (): void => {
        const taken = this.takeGate(request.toolCallId);
        if (!taken) return;
        log.info("gate cancelled by the call it belongs to", { toolCallId: request.toolCallId });
        this.settleGate(request.toolCallId, taken, "cancelled");
      };
      gate.onAbort = onAbort;
      signal.addEventListener("abort", onAbort, { once: true });
    }

    if (request.timeoutMs !== null) {
      const timeoutMs = request.timeoutMs;
      gate.deadline = setTimeout(() => {
        const taken = this.takeGate(request.toolCallId);
        if (!taken) return;
        log.warn("gate timed out, settling as unavailable", {
          toolCallId: request.toolCallId,
          timeoutMs,
        });
        this.settleGate(request.toolCallId, taken, "unavailable");
      }, timeoutMs);
    }

    this.audit({ phase: "asked", requestId: request.toolCallId, ...context });
    try {
      this.options.emit(gate.event);
    } catch (error) {
      const taken = this.takeGate(request.toolCallId);
      log.warn("gate could not reach an approver", {
        toolCallId: request.toolCallId,
        error: String(error),
      });
      if (taken) this.settleGate(request.toolCallId, taken, "unavailable");
      return promise;
    }
    log.info("gate opened", {
      toolCallId: request.toolCallId,
      event: gate.event.type,
      timeoutMs: request.timeoutMs,
    });
    return promise;
  }

  private takeGate(toolCallId: string): PendingGate | null {
    const gate = this.pending.get(toolCallId);
    if (!gate) return null;
    this.pending.delete(toolCallId);
    if (gate.deadline) clearTimeout(gate.deadline);
    if (gate.signal && gate.onAbort) gate.signal.removeEventListener("abort", gate.onAbort);
    return gate;
  }
}

function neverAsksReason(request: PermissionGateRequest): string {
  if (request.targetMode) {
    return `Denied: this session never asks for approval, so the one-shot escalation to ${request.targetMode} mode was refused. Don't retry the escalation; narrow the request or stop and tell the user what the call needs.`;
  }
  return `Blocked: ${request.what} matches a dangerous-command rule, and this session never asks for approval. Don't retry it; use a safe alternative if one exists, or stop and tell the user the exact command to run manually.`;
}

function noApproverReason(request: PermissionGateRequest): string {
  if (request.targetMode) {
    return `Denied: nobody can approve the one-shot escalation to ${request.targetMode} mode because this session runs unattended (scheduled task, subagent or API call). Don't retry the escalation; narrow the request or stop and tell the user what the call needs.`;
  }
  return `Blocked: ${request.what} matches a dangerous-command rule, and nobody can approve it in this unattended session. Don't retry it; use a safe alternative if one exists, or stop and tell the user the exact command to run manually.`;
}

function denialReason(request: PermissionGateRequest, decision: PermissionDecision): string {
  switch (decision) {
    case "rejected":
      return request.deniedSubject
        ? `Denied by user: ${request.deniedSubject}`
        : "Denied by user";
    case "cancelled":
      return "Denied: the approval request was cancelled before anyone answered.";
    default:
      return "Denied: nobody could approve this request.";
  }
}
