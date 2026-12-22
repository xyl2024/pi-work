import type { ContextUsage } from "./session-runtime-state";
import type { SessionEvent } from "./session-events";
import type { AgentMessage, ToolSelection } from "./types";
import type { LlmAuditSource } from "./llm-audit-types";
import type { ModelCallCommandOptions } from "./token-audit-types";

export type SessionRuntimeCommand = Record<string, unknown>;

export type SessionRuntimeSendOptions = ModelCallCommandOptions;

export type SessionRuntimeListener = (event: SessionEvent) => void;

export interface SessionRuntimeModel {
  id: string;
  provider: string;
}

export interface SessionRuntimeSuggestion {
  leafId: string;
  suggestion: string;
  generatedAt: number;
}

export type ExecutionOwnership = "session" | "caller";

export interface SessionRuntimeBackgroundWork {
  runningJobs: number;
  unfinishedSubagentTasks: number;
}

export interface SessionRuntime {
  readonly sessionId: string;
  readonly realSessionId?: string;
  readonly sessionFile: string;
  readonly toolSelection: ToolSelection;
  readonly isBackgroundSession: boolean;
  readonly executionOwnership: ExecutionOwnership;
  readonly model: SessionRuntimeModel | null;
  readonly source: LlmAuditSource;

  isAlive(): boolean;
  isRunning(): boolean;
  isCompacting(): boolean;
  getContextUsage(): ContextUsage | undefined;
  effectiveSystemPrompt(): string;

  lastAssistantMessage(): AgentMessage | null;
  appendSessionInfo(name: string): void;
  appendCustomEntry(customType: string, data?: unknown): void;
  rename(name: string): Promise<void>;
  backgroundWork(): Promise<SessionRuntimeBackgroundWork>;

  setToolSelection(selection: unknown): void;
  emitSuggestion(publication: SessionRuntimeSuggestion): void;
  emitTreeUpdate(): void;

  onEvent(listener: SessionRuntimeListener): () => void;
  onDestroy(cb: () => void): () => void;
  snapshotLiveSystemPromptBatches?(): SessionEvent[];
  snapshotPendingModelRetry?(): SessionEvent | null;

  send(command: SessionRuntimeCommand, options?: SessionRuntimeSendOptions): Promise<unknown>;
  destroy(): void;
}
