import type { ExecutionOwnership } from "./session-runtime";
import type { SessionSourceKind } from "./session-source-marker";

export interface SessionExecutionOwnershipInput {
  executionOwnership?: ExecutionOwnership;
  source?: SessionSourceKind;
}

export function sessionExecutionOwnership(
  input: SessionExecutionOwnershipInput | null | undefined,
): ExecutionOwnership {
  if (input?.executionOwnership) return input.executionOwnership;
  return input?.source === "channel" ? "caller" : "session";
}

export function sessionExecutionIsCallerOwned(
  input: SessionExecutionOwnershipInput | null | undefined,
): boolean {
  return sessionExecutionOwnership(input) === "caller";
}
