import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import type { ToolSelection } from "@/lib/shared/types";

export type ChannelsPage = { kind: "browse" } | { kind: "form" };

export type ChannelProvider = "wechat";
export type ChannelStatus = "pending" | "connected" | "disabled" | "expired";

export interface ChannelRecord {
  id: string;
  name: string;
  provider: ChannelProvider;
  status: ChannelStatus;
  workspaceId: string | null;
  modelProvider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
  toolNames: ToolSelection;
  sandboxPolicy: SandboxPolicy;
  currentSessionId: string | null;
  syncBuf: string;
  accountId: string | null;
  userId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelWorkerHealth {
  lastPollAt: string | null;
  lastFailureAt: string | null;
  consecutiveFailures: number;
  nextRetryAt: string | null;
}

export interface ChannelActivity {
  ts: string;
  kind:
    | "message_received"
    | "session_started"
    | "agent_sent"
    | "agent_done"
    | "agent_error"
    | "reply"
    | "reply_failed"
    | "session_reset"
    | "steer"
    | "workspace_missing"
    | "workspace_unusable"
    | "token_expired"
    | "worker_started"
    | "worker_stopped"
    | "config_changed";
  text?: string;
  fromUserId?: string;
  sessionId?: string;
  durationMs?: number;
  detail?: string;
}
