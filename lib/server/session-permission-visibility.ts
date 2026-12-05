import {
  DEFAULT_SANDBOX_POLICY,
  parseSandboxPolicy,
  sameSandboxPolicy,
  type SandboxPolicy,
} from "../shared/sandbox-policy";
import { getRpcSession } from "./session-registry";
import { readSessionSandboxPolicy, readSessionSandboxPolicies } from "./session-sandbox-policy";
import { resolveBackgroundSessionIdentity } from "./session-identity";
import { listSubagentChildConfigSnapshots } from "./subagent-store";
import { listRunSessionPermissionModes } from "./scheduler/store";

export interface SessionSandboxState {
  policy: SandboxPolicy;
  background: boolean;
}

function snapshotPolicy(configSnapshot: string | null): SandboxPolicy {
  if (!configSnapshot) return { ...DEFAULT_SANDBOX_POLICY };
  try {
    const parsed = JSON.parse(configSnapshot) as { permissionMode?: unknown };
    return parseSandboxPolicy(parsed.permissionMode);
  } catch {
    return { ...DEFAULT_SANDBOX_POLICY };
  }
}

export function resolveSessionSandboxPolicy(sessionId: string): SessionSandboxState {
  const live = getRpcSession(sessionId);
  if (live?.isAlive()) {
    return { policy: live.sandboxPolicy, background: live.isBackgroundSession };
  }

  const { subagentTask, scheduledPermissionMode } = resolveBackgroundSessionIdentity(sessionId);
  if (subagentTask) {
    return { policy: snapshotPolicy(subagentTask.configSnapshot), background: true };
  }

  if (scheduledPermissionMode !== null) {
    return { policy: parseSandboxPolicy(scheduledPermissionMode), background: true };
  }

  return { policy: readSessionSandboxPolicy(sessionId), background: false };
}

export function resolveSessionSandboxPolicies(
  sessionIds: readonly string[],
): Record<string, SessionSandboxState> {
  const subagentSnapshots = new Map<string, string | null>();
  for (const row of listSubagentChildConfigSnapshots()) {
    if (!subagentSnapshots.has(row.childSessionId)) {
      subagentSnapshots.set(row.childSessionId, row.configSnapshot);
    }
  }
  const runModes = listRunSessionPermissionModes();
  const sidecarPolicies = readSessionSandboxPolicies();

  const resolved: Record<string, SessionSandboxState> = {};
  for (const sessionId of sessionIds) {
    const live = getRpcSession(sessionId);
    if (live?.isAlive()) {
      resolved[sessionId] = {
        policy: live.sandboxPolicy,
        background: live.isBackgroundSession,
      };
      continue;
    }
    if (subagentSnapshots.has(sessionId)) {
      resolved[sessionId] = {
        policy: snapshotPolicy(subagentSnapshots.get(sessionId) ?? null),
        background: true,
      };
      continue;
    }
    const runMode = runModes[sessionId];
    if (runMode) {
      resolved[sessionId] = { policy: parseSandboxPolicy(runMode), background: true };
      continue;
    }
    resolved[sessionId] = {
      policy: sidecarPolicies[sessionId] ?? { ...DEFAULT_SANDBOX_POLICY },
      background: false,
    };
  }
  return resolved;
}

export function sessionSandboxFields(
  state: SessionSandboxState | undefined,
): { sandboxPolicy?: SandboxPolicy; background?: boolean } {
  if (!state) return {};
  return {
    ...(!sameSandboxPolicy(state.policy, DEFAULT_SANDBOX_POLICY)
      ? { sandboxPolicy: state.policy }
      : {}),
    ...(state.background ? { background: true } : {}),
  };
}
