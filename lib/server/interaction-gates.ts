import type { SessionEvent } from "../shared/session-events";
import {
  DEFAULT_PERMISSION_MODE,
  type SessionPermissionMode,
} from "../shared/permission-mode";
import { createLogger } from "./logger";

const log = createLogger("interaction-gates");

export type PermissionDecision = "allow_once" | "allow_similar" | "deny";

export interface PermissionGateRequest {
  toolCallId: string;
  rule: string;
  command: string;
  what: string;
  deniedSubject?: string;
  timeoutMs: number | null;
}

export type GateOutcome =
  | { decision: "allow" }
  | { decision: "deny"; reason: string };

export interface InteractionGatesOptions {
  emit: (event: SessionEvent) => void;
  permissionMode?: () => SessionPermissionMode;
}

interface PendingGate {
  promise: Promise<unknown>;
  settle(decision: unknown): void;
  reject(reason: string): void;
  memoKey: string | null;
  event: SessionEvent;
  deadline: ReturnType<typeof setTimeout> | null;
}

export class InteractionGates {
  private readonly pending = new Map<string, PendingGate>();
  private readonly allowedRules = new Set<string>();

  constructor(private readonly options: InteractionGatesOptions) {}

  async runPermissionGate(request: PermissionGateRequest): Promise<GateOutcome> {
    const mode = this.options.permissionMode?.() ?? DEFAULT_PERMISSION_MODE;
    if (mode === "auto_deny") {
      return { decision: "deny", reason: autoDenyReason(request.what) };
    }
    if (this.allowedRules.has(request.rule)) return { decision: "allow" };
    const decision = await this.openGate<PermissionDecision>({
      toolCallId: request.toolCallId,
      event: {
        type: "permission_request",
        toolCallId: request.toolCallId,
        ruleName: request.rule,
        command: request.command,
      },
      memoKey: request.rule,
      deadline:
        request.timeoutMs === null
          ? null
          : { timeoutMs: request.timeoutMs, lapse: "deny" },
    });
    if (decision !== "deny") return { decision: "allow" };
    return { decision: "deny", reason: denialReason(request) };
  }

  resolvePermission(toolCallId: string, decision: PermissionDecision): boolean {
    const gate = this.takeGate(toolCallId);
    if (!gate) return false;
    if (decision === "allow_similar" && gate.memoKey) this.allowedRules.add(gate.memoKey);
    gate.settle(decision);
    log.info("permission resolved", { toolCallId, decision });
    return true;
  }

  snapshot(): SessionEvent[] {
    return [...this.pending.values()].map((gate) => ({ ...gate.event }));
  }

  invalidatePermissions(): void {
    for (const toolCallId of [...this.pending.keys()]) {
      const taken = this.takeGate(toolCallId);
      if (!taken) continue;
      taken.settle("deny");
      log.info("pending permission denied on disconnect", { toolCallId });
    }
    this.allowedRules.clear();
  }

  denyPending(): void {
    for (const toolCallId of [...this.pending.keys()]) {
      const taken = this.takeGate(toolCallId);
      if (!taken) continue;
      taken.settle("deny");
      log.info("pending permission denied by an interrupting steer", { toolCallId });
    }
  }

  invalidateAll(): void {
    for (const gate of this.pending.values()) {
      if (gate.deadline) clearTimeout(gate.deadline);
      gate.reject("destroyed");
    }
    this.pending.clear();
    this.allowedRules.clear();
  }

  clearSessionMemo(): void {
    if (this.allowedRules.size === 0) return;
    this.allowedRules.clear();
    log.info("session permission memo cleared");
  }

  private openGate<Decision>(params: {
    toolCallId: string;
    event: SessionEvent;
    memoKey: string | null;
    deadline: { timeoutMs: number; lapse: Decision } | null;
  }): Promise<Decision> {
    const existing = this.pending.get(params.toolCallId);
    if (existing) return existing.promise as Promise<Decision>;

    let resolveWait!: (decision: Decision) => void;
    let rejectWait!: (reason: string) => void;
    const promise = new Promise<Decision>((resolve, reject) => {
      resolveWait = resolve;
      rejectWait = reject;
    });
    const gate: PendingGate = {
      promise,
      settle: (decision) => resolveWait(decision as Decision),
      reject: rejectWait,
      memoKey: params.memoKey,
      event: params.event,
      deadline: null,
    };
    this.pending.set(params.toolCallId, gate);

    if (params.deadline) {
      const { timeoutMs, lapse } = params.deadline;
      gate.deadline = setTimeout(() => {
        if (!this.pending.delete(params.toolCallId)) return;
        log.warn("gate timed out, settling with its deadline decision", {
          toolCallId: params.toolCallId,
          timeoutMs,
        });
        resolveWait(lapse);
      }, timeoutMs);
    }

    this.options.emit(gate.event);
    log.info("gate opened", {
      toolCallId: params.toolCallId,
      event: params.event.type,
      timeoutMs: params.deadline?.timeoutMs ?? null,
    });
    return promise;
  }

  private takeGate(toolCallId: string): PendingGate | null {
    const gate = this.pending.get(toolCallId);
    if (!gate) return null;
    this.pending.delete(toolCallId);
    if (gate.deadline) clearTimeout(gate.deadline);
    return gate;
  }
}

function autoDenyReason(what: string): string {
  return `Blocked: ${what} matches a dangerous-command rule, and this unattended session is configured to auto-deny dangerous commands. Don't retry it; use a safe alternative if one exists, or stop and tell the user the exact command to run manually.`;
}

function denialReason(request: PermissionGateRequest): string {
  return request.deniedSubject
    ? `Denied by user: ${request.deniedSubject}`
    : "Denied by user";
}
