import { notifyStatus } from "@/lib/server/status-stream/events";
import { isInsideAgentHost, reportGlobalSignalToMother } from "./action-client";

export function announceTokenUsage(): void {
  if (isInsideAgentHost()) {
    reportGlobalSignalToMother("token_audit");
    return;
  }
  notifyStatus("global");
}
