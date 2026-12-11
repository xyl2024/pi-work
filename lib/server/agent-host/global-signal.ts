import { notifyStatus } from "@/lib/server/status-stream/events";
import type { AgentHostBackgroundJobsSnapshot, AgentHostGlobalStatusFrame } from "@/lib/shared/agent-host-protocol";
import { applyBackgroundJobsSnapshot } from "../background-jobs-status";
import { isInsideAgentHost, reportGlobalSignalToMother } from "./action-client";

export function announceTokenUsage(): void {
  announceGlobalSignal({ type: "global_status", signal: "token_audit", at: Date.now() });
}

export function announceBackgroundJobs(snapshot: AgentHostBackgroundJobsSnapshot): void {
  announceGlobalSignal({ type: "global_status", signal: "background_jobs", at: Date.now(), backgroundJobs: snapshot });
}

function announceGlobalSignal(frame: AgentHostGlobalStatusFrame): void {
  if (isInsideAgentHost()) {
    reportGlobalSignalToMother(frame);
    return;
  }
  applyGlobalStatusFrame(frame);
}

export function applyGlobalStatusFrame(frame: AgentHostGlobalStatusFrame): void {
  switch (frame.signal) {
    case "token_audit":
      notifyStatus("global");
      return;
    case "background_jobs":
      applyBackgroundJobsSnapshot(frame.backgroundJobs);
      return;
    default: {
      const exhaustive: never = frame;
      return exhaustive;
    }
  }
}
