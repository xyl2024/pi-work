import type {
  AgentMessage,
  ChangeMarker,
  CompactionPoint,
  SessionInfo,
  SystemPromptChange,
  ToolInfo,
  ToolResultMessage,
  ToolSelection,
} from "./types";
import type { AgentPhase, ContextUsage, RetryInfo, SessionStats } from "./session-runtime-state";
import type { ExecutionOwnership } from "./session-runtime";
import type { ContextComposition } from "./context-composition";
import type { ThinkingLevelOption } from "./thinking-level-utils";
import type { SandboxMode, SandboxPolicy } from "./sandbox-policy";
import type { SessionStreamingReader } from "./streaming-snapshot";
import type { AskUserQuestionsCardState } from "./ask-user-questions-session";
import type { AskUserQuestionAnswer } from "./ask-user-questions-tool-types";
import type { SessionPermissionDecision } from "./permission-decisions";
import type { LiveSystemPromptBatch } from "./system-prompt-batches";

export interface SessionSourceModelRef {
  provider: string;
  modelId: string;
}

export interface SessionSourceModelOption {
  id: string;
  name: string;
  provider: string;
  reasoning?: boolean;
  input?: string[];
  contextWindow?: number;
  maxTokens?: number;
  cost?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };
}

export interface SessionSourceImage {
  data: string;
  mimeType: string;
}

export type { SessionPermissionDecision };

export interface SessionPendingPermission {
  toolCallId: string;
  command: string;
  targetMode?: string;
  justification?: string;
}

export interface SessionSourceState {
  sessionId: string | null;
  loading: boolean;
  error: string | null;
  runtimeError: string | null;
  isNew: boolean;
  sessionInfo: SessionInfo | null;
  messages: AgentMessage[];
  entryIds: string[];
  entryTimestamps: (number | undefined)[];
  compactionPoints: CompactionPoint[];
  changeMarkers: ChangeMarker[];
  systemPromptChanges: SystemPromptChange[];
  liveSystemPromptBatches: LiveSystemPromptBatch[];
  inFlightToolResults: Map<string, ToolResultMessage>;
  activeLeafId: string | null;
  isStreaming: boolean;
  isRunning: boolean;
  agentPhase: AgentPhase;
  retryInfo: RetryInfo | null;
  queuedCount: number;
  ended: boolean;
  pendingPermission: SessionPendingPermission | null;
  askUserQuestions: ReadonlyMap<string, AskUserQuestionsCardState>;
  askUserQuestionAnswers: ReadonlyMap<string, AskUserQuestionAnswer[]>;
  displayModel: SessionSourceModelRef | null;
  currentModel: SessionSourceModelRef | null;
  newSessionModel: SessionSourceModelRef | null;
  modelList: SessionSourceModelOption[];
  modelNames: Record<string, string>;
  modelIcons: Record<string, string>;
  modelThinkingLevels: Record<string, string[]>;
  modelThinkingLevelMaps: Record<string, Record<string, string | null>>;
  thinkingLevel: ThinkingLevelOption;
  sandboxPolicy: SandboxPolicy;
  isBackgroundSession: boolean;
  executionOwnership: ExecutionOwnership;
  toolSelection: ToolSelection;
  availableTools: ToolInfo[];
  toolsLoading: boolean;
  toolsError: string | null;
  userMessageHistory: string[];
  suggestedPrompt: string | null;
  subagentRefreshKey: number;
  contextUsage: ContextUsage | null;
  sessionStats: SessionStats;
  contextComposition: ContextComposition | null;
}

export interface SessionSourceHandle<T> {
  current: T;
}

export interface SessionSourceHandles {
  scrollContainer: SessionSourceHandle<HTMLDivElement | null>;
  messagesEnd: SessionSourceHandle<HTMLDivElement | null>;
  lastUserMessage: SessionSourceHandle<HTMLDivElement | null>;
  pendingScrollToBottom: SessionSourceHandle<boolean>;
}

export interface SessionSource {
  handles: SessionSourceHandles;
  streaming: SessionStreamingReader;
  getState(): SessionSourceState;
  subscribe(listener: () => void): () => void;
  send(text: string, images?: readonly SessionSourceImage[]): Promise<boolean>;
  sendQueued(text: string, images?: readonly SessionSourceImage[]): Promise<void>;
  abort(): Promise<void>;
  respondPermission(toolCallId: string, decision: SessionPermissionDecision): Promise<void>;
  answerAskUserQuestions?(toolCallId: string, answers: AskUserQuestionAnswer[]): Promise<void>;
  selectModel(model: SessionSourceModelRef): Promise<void>;
  selectThinkingLevel?(level: ThinkingLevelOption): Promise<void>;
  selectTools?(selection: ToolSelection): Promise<void>;
  ensureTools?(): Promise<void>;
  setSandboxMode?(mode: SandboxMode): Promise<void>;
  navigate?(entryId: string | null): Promise<void>;
  compact?(): Promise<void>;
  switchSession(sessionId: string): Promise<void>;
  createSession(): Promise<void>;
}

export function sessionSourceError(state: SessionSourceState): string | null {
  return state.error ?? state.runtimeError;
}

export function sessionSourceCanSend(state: SessionSourceState): boolean {
  return !state.ended && !state.isRunning;
}
