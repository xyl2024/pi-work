import {
  createAgentSession,
  DefaultResourceLoader,
  isToolCallEventType,
  ModelRuntime,
  type AgentSessionEvent,
} from "@earendil-works/pi-coding-agent";
import {
  activePathHasSystemPromptChangeEntry,
  cacheSessionPath,
  invalidateSessionListCache,
  persistedSystemPrompt,
  stripSessionInfoNodes,
  fallbackSessionLeafId,
} from "./session-reader";
import type { AgentSessionLike, ContextUsage, ToolInfo } from "./pi-types";
import type {
  ExecutionOwnership,
  SessionRuntime,
  SessionRuntimeBackgroundWork,
  SessionRuntimeModel,
  SessionRuntimeSuggestion,
} from "../shared/session-runtime";
import type { SessionEvent } from "../shared/session-events";
import {
  buildMessageOriginEntryData,
  isMessageOrigin,
  normalizeMessageOrigin,
  MESSAGE_ORIGIN_ENTRY_TYPE,
  type MessageOrigin,
} from "../shared/message-origin";
import { ASSISTANT_SESSION_ENTRY_TYPE, buildAssistantSessionMarkerData } from "../shared/assistant-marker";
import { SYSTEM_PROMPT_CHANGE_ENTRY_TYPE, type SystemPromptChangeEntryData } from "../shared/system-prompt-change";
import { systemPromptBatchesFromChange, type SystemPromptBatch } from "../shared/system-prompt-batches";
import {
  SESSION_SOURCE_ENTRY_TYPE,
  buildSessionSourceMarkerData,
  runtimeSourceToSessionSource,
} from "../shared/session-source-marker";
import { ASSISTANT_SYSTEM_PROMPT } from "../shared/assistant-prompt";
import { extractMessageText } from "../shared/message-content";
import type { AgentMessage } from "../shared/types";
import type { ToolSelection } from "../shared/types";
import { migrateToolNames } from "../shared/subagent";
import type { WebToolSource } from "../shared/web-tools";
import { isDeclarableTool, mergeActiveToolNames, rewriteExtensionToolExposures } from "../shared/tool-selection";
import { applySessionToolSelection, restoreTranscriptToolLoadout } from "./session-tool-loadout";
import { createLogger, elapsedMs } from "./logger";
import { builtinExtensionFactories } from "./builtin-extensions";
import { readConfig } from "./config";
import { translateSystemPrompt } from "./system-prompt-i18n";
import { expandMessageSkillCommands } from "./expand-message-skill-commands";
import type { SkillSource } from "@/lib/shared/expand-skill-commands";
import path from "node:path";

import { recordCall } from "./token-audit-store";
import { announceTokenUsage } from "./agent-host/global-signal";
import {
  getAuditModelRuntime,
  getModelWithModelsRefresh,
  installLlmFetchAudit,
  runWithLlmAuditContext,
} from "./llm-audit";
import type { LlmAuditSource } from "../shared/llm-audit-types";
import type { ModelCallCommandOptions } from "../shared/token-audit-types";
import { writeSessionName, deleteSessionName } from "./session-names";
import { ensureSuggestionForCurrentLeaf } from "./suggested-prompt-background";
import { readSessionToolSelection, writeSessionToolSelection } from "./session-tools-config";
import { resolveCwdToolSelection } from "./cwd-tools-config";
import { buildAskUserQuestionsTool } from "./ask-user-questions-tool";
import { countBatchToolCalls, stopTurnAfterQuestions } from "./ask-user-questions-batch-stop";
import { celebrateTool } from "./celebrate-tool";
import { piWorkUiTool } from "./pi-work-ui-tool";
import { resolveMemoryInjectionForSession } from "./memory-injection";
import { getRegistry, registerSessionRuntime, unregisterSessionRuntime } from "./session-registry";
import { notifyStatus } from "./status-stream/events";
import { forgetWorktreeSignals, signalWorktreeMutations } from "./status-stream/worktree";
import { webTools } from "./web-tools";
import { SystemPromptRequestProjection } from "./system-prompt/projection";
import { detectSystemPromptChange, forgetSystemPromptChangeBaseline } from "./system-prompt/change-detection";
import { filterPiWorkSkills } from "./system-prompt/skills";
import { loadAppendSystemPromptBase } from "./system-prompt/append-base";
import { loadProjectContextFiles } from "./system-prompt/project-context";
import { renderRequestSystemPrompt, type SystemPromptChannelOptions } from "./system-prompt/request";
import type { SystemPromptChannel } from "./system-prompt/renderer";
import {
  createPromptInjectionState,
  persistentPromptInjectionsFromBranch,
  promptInjectionsToRender,
  type PromptInjectionState,
} from "./system-prompt/injections";
import { SYSTEM_PROMPT_INJECTION_ENTRY_TYPE } from "../shared/system-prompt-injections";
import { PROMPT_INJECTION_COMMAND, runPromptInjectionAction } from "./system-prompt/injection-actions";
import { registerAgentLoopPromptInjectionHooks } from "./system-prompt/injection-hooks";
import { piWorkTools } from "./self-tools/pi-work-tools";
import { subagentTool } from "./subagent-tool";
import { stopAllSubagentTasksForParent, SUBAGENT_PARENT_STOPPED } from "./subagent-tasks";
import { beginSteerAbort } from "./steer-abort";
import {
  formatAnswersSummary,
  hasUnansweredRequired,
  sanitizeAskUserQuestionAnswers,
  type AskUserQuestion,
  type AskUserQuestionAnswer,
} from "../shared/ask-user-questions-tool-types";
import {
  ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE,
  ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE,
  buildAskUserQuestionsAnswerEntryData,
  buildAskUserQuestionsRequestEntryData,
  reduceAskUserQuestions,
  type AskUserQuestionsCardState,
} from "../shared/ask-user-questions-session";
import { matchSelfKillCommand } from "./self-protection";
import { isBackgroundSessionSource, type RuntimeSessionSource } from "../shared/session-source-marker";
import {
  DEFAULT_SANDBOX_POLICY,
  isSandboxMode,
  isSandboxPolicy,
  parseSandboxPolicyInput,
  type LegacyPermissionMode,
  type SandboxMode,
  type SandboxPolicy,
} from "../shared/sandbox-policy";
import { readSessionSandboxPolicy, writeSessionSandboxPolicy } from "./session-sandbox-policy";
import { resolveSandboxPolicy } from "./sandbox/policy";
import { type EscalationAsker } from "./sandbox/escalation";
import { sandboxEscalationSubject } from "../shared/sandbox-denial";
import { createPiWorkBashTool, createPiWorkPowerShellTool } from "./pi-shell-tools";
import { createPiWorkEditTool, createPiWorkReadTool, createPiWorkWriteTool } from "./pi-work-fs-tools";
import { waitCommandTool } from "./wait-command-tool";
import { agentToolDenylist } from "./agent-tool-denylist";
import { notify } from "./notifications";
import { readSessionNotify } from "./session-notify";
import { computeContextComposition, type ContextComposition } from "../shared/context-composition";
import { getContextTokenCounter, type TokenCounter } from "./context-tokenizer";
import { getChannel } from "./channels/db";
import type { NotificationPayload, TaskNotification } from "../shared/notifications";
import { InteractionGates } from "./interaction-gates";
import { sessionIdleDestroyMs } from "./session-idle-ownership";

const log = createLogger("rpc-manager");

let systemPromptChangeFallbackCounter = 0;

export type AskUserQuestionsRequestEvent = Extract<SessionEvent, { type: "ask_user_questions_request" }>;

type EventListener = (event: SessionEvent) => void;

export type SendOptions = ModelCallCommandOptions;

export class AgentSessionWrapper implements SessionRuntime {
  private listeners: EventListener[] = [];
  private unsubscribe: (() => void) | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly destroyCallbacks = new Set<() => void>();
  private _alive = true;
  private _running = false;
  private compactInFlight = false;
  private cachedContextUsage: ContextUsage | undefined;
  readonly gates: InteractionGates;
  private lastAssistantText = "";
  private _toolSelection: ToolSelection = "all";
  private _sandboxPolicy: SandboxPolicy = DEFAULT_SANDBOX_POLICY;
  private readonly systemPromptProvider?: () => string;
  private readonly background: boolean;
  readonly promptInjections: PromptInjectionState;
  readonly executionOwnership: ExecutionOwnership;
  private readonly persistsSessionConfig: boolean;
  private readonly skillSources: readonly SkillSource[];
  private readonly allowedToolNames: readonly string[] | undefined;
  private contextComposition: ContextComposition | null = null;
  private compositionRefreshId = 0;
  private pendingPromptOrigins: ReturnType<typeof buildMessageOriginEntryData>[] = [];
  private recentSystemPromptBatches: SessionEvent[] = [];
  private compositionRefreshChain: Promise<void> = Promise.resolve();
  private lastCompositionInput: {
    anchoredTotalTokens: number | null;
    systemPrompt: string;
    toolCount: number;
    messageCount: number;
  } | null = null;

  constructor(
    public readonly inner: AgentSessionLike,
    public readonly source: LlmAuditSource = "user",
    public readonly cwd: string | null = null,
    sandboxPolicy: SandboxPolicy = DEFAULT_SANDBOX_POLICY,
    options: {
      systemPromptProvider?: () => string;
      background?: boolean;
      skillSources?: readonly SkillSource[];
      executionOwnership?: ExecutionOwnership;
      allowedToolNames?: readonly string[];
    } = {},
  ) {
    this._sandboxPolicy = sandboxPolicy;
    this.systemPromptProvider = options.systemPromptProvider;
    this.background = options.background ?? false;
    this.executionOwnership = options.executionOwnership ?? "session";
    this.persistsSessionConfig = this.executionOwnership === "session";
    this.skillSources = options.skillSources ?? [];
    this.allowedToolNames = options.allowedToolNames;
    this.promptInjections = createPromptInjectionState({
      persist: (entry) => {
        try {
          this.inner.sessionManager.appendCustomEntry(SYSTEM_PROMPT_INJECTION_ENTRY_TYPE, entry);
        } catch (error) {
          log.warn("failed to persist prompt injection", { sessionId: this.sessionId, error: String(error) });
        }
      },
    });
    const branchSource = this.inner.sessionManager as { getBranch?: () => readonly unknown[] };
    if (typeof branchSource.getBranch === "function") {
      this.promptInjections.restorePersistent(persistentPromptInjectionsFromBranch(branchSource.getBranch()));
    }
    this.gates = new InteractionGates({
      emit: (event) => this.emit(event),
      sandboxPolicy: () => this._sandboxPolicy,
      grantSessionMode: (mode) => this.recordSessionMode(mode),
      unattended: () => this.background,
      audit: (entry) => log.info(`permission ${entry.phase}`, { ...entry }),
    });
  }

  private applySandboxMode(mode: SandboxMode): SandboxPolicy {
    if (this.background) {
      throw new Error("Sandbox mode is fixed for an unattended session");
    }
    const policy = { ...this._sandboxPolicy, mode };
    if (this.persistsSessionConfig && !writeSessionSandboxPolicy(this.sessionId, policy)) {
      log.warn("failed to persist session sandbox policy", {
        sessionId: this.sessionId,
        mode,
      });
    }
    this.adoptSandboxPolicy(policy);
    return this._sandboxPolicy;
  }

  private recordSessionMode(mode: SandboxMode): boolean {
    if (this.background) return false;
    const policy = { ...this._sandboxPolicy, mode };
    if (this.persistsSessionConfig && !writeSessionSandboxPolicy(this.sessionId, policy)) {
      log.warn("session-wide approval could not be persisted", {
        sessionId: this.sessionId,
        mode,
      });
      return false;
    }
    this.adoptSandboxPolicy(policy);
    return true;
  }

  private adoptSandboxPolicy(policy: SandboxPolicy): void {
    this._sandboxPolicy = policy;
    this.refreshSandboxPrompt();
    this.emit({ type: "sandbox_policy_changed", policy });
    log.info("sandbox mode changed", { sessionId: this.sessionId, mode: policy.mode });
  }

  private refreshSandboxPrompt(): void {
    this.applyActiveTools();
  }

  private emit(event: SessionEvent): void {
    if (!this._alive) return;
    for (const l of this.listeners) {
      try {
        l(event);
      } catch {}
    }
  }

  get sessionId(): string {
    return this.inner.sessionId;
  }

  get sessionFile(): string {
    return this.inner.sessionFile ?? "";
  }

  get toolSelection(): ToolSelection {
    return this._toolSelection;
  }

  setToolSelection(selection: unknown): void {
    if (selection === "all") this._toolSelection = "all";
    else if (Array.isArray(selection) && selection.every((name) => typeof name === "string")) {
      this._toolSelection = migrateToolNames(selection as string[]);
    }
  }

  applyActiveTools(): void {
    applySessionToolSelection(this.inner, this._toolSelection, { allowedToolNames: this.allowedToolNames });
  }

  get sandboxPolicy(): SandboxPolicy {
    return this._sandboxPolicy;
  }

  get isBackgroundSession(): boolean {
    return this.background;
  }

  get model(): SessionRuntimeModel | null {
    const model = this.inner.model;
    return model ? { id: model.id, provider: model.provider } : null;
  }

  isAlive(): boolean {
    return this._alive;
  }

  isRunning(): boolean {
    return this._running || this.compactInFlight || this.inner.isStreaming || this.inner.isCompacting;
  }

  isCompacting(): boolean {
    return this.compactInFlight || this.inner.isCompacting;
  }

  lastAssistantMessage(): AgentMessage | null {
    const messages = this.inner.agent?.state?.messages ?? [];
    const last = [...messages]
      .reverse()
      .find((message) => !!message && typeof message === "object" && message.role === "assistant");
    return (last as AgentMessage | undefined) ?? null;
  }

  appendSessionInfo(name: string): void {
    this.inner.sessionManager.appendSessionInfo(name);
  }

  appendCustomEntry(customType: string, data?: unknown): void {
    this.inner.sessionManager.appendCustomEntry(customType, data);
  }

  async rename(name: string): Promise<void> {
    this.appendSessionInfo(name);
  }

  async backgroundWork(): Promise<SessionRuntimeBackgroundWork> {
    const { countSessionBackgroundWork } = await import("./session-background-work");
    return countSessionBackgroundWork(this.sessionId);
  }

  getContextComposition(): ContextComposition | null {
    return this.contextComposition;
  }

  getContextUsage(): ContextUsage | undefined {
    return this.cachedContextUsage;
  }

  private refreshContextUsage(): void {
    this.cachedContextUsage = this.inner.getContextUsage();
  }

  start(): void {
    this.refreshSandboxPrompt();
    log.info("agent wrapper started", {
      sessionId: this.sessionId,
      sessionFile: this.sessionFile || undefined,
    });
    this.refreshContextUsage();
    this.unsubscribe = this.inner.subscribe((event: AgentSessionEvent) => {
      this.refreshContextUsage();
      this.updateRunningState(event);
      this.resetIdleTimer();
      if (event.type === "agent_end") {
        this.promptInjections.endRun();
        this.logEmptyTerminalReply(event);
        this.scheduleContextCompositionRefresh();
      }
      if (event.type === "agent_start") {
        this.lastAssistantText = "";
      } else if (event.type === "message_end") {
        if ((event.message as { role?: string }).role === "user") {
          this.consumePromptOrigin(event);
        }
        const body = extractAssistantBodyText(event.message);
        if (body) this.lastAssistantText = body;
      } else if (event.type === "agent_settled") {
        void this.deliverSessionNotify();
        void ensureSuggestionForCurrentLeaf(this.sessionId, {
          onSuggestion: (publication) => this.emitSuggestion(publication),
        });
      }
      if (event.type === "message_end") {
        this.emitTreeUpdate();
        this.scheduleContextCompositionRefresh();
      }
      if (event.type === "session_info_changed") {
        const name = (event as { name?: unknown }).name;
        if (typeof name === "string" && name.trim()) {
          try {
            writeSessionName(this.sessionId, name);
          } catch (err) {
            log.warn("failed to mirror session name to sidecar", {
              sessionId: this.sessionId,
              error: String(err),
            });
          }
        } else if (name === "" || name === undefined || name === null) {
          deleteSessionName(this.sessionId);
        }
      }
      this.emit(event);
      signalWorktreeMutations(this.sessionId, this.cwd, event);
    });
    this.scheduleContextCompositionRefresh();
    this.resetIdleTimer();
  }

  postQuestions(toolCallId: string, questions: AskUserQuestion[]): void {
    this.appendCustomEntry(
      ASK_USER_QUESTIONS_REQUEST_ENTRY_TYPE,
      buildAskUserQuestionsRequestEntryData(toolCallId, questions),
    );
    this.emit({
      type: "ask_user_questions_request",
      toolCallId,
      questions,
      ts: Date.now(),
    });
  }

  private questionCards(): Map<string, AskUserQuestionsCardState> {
    return reduceAskUserQuestions(this.inner.sessionManager.getEntries());
  }

  private async answerQuestions(toolCallId: string, answers: unknown): Promise<{ ok: true }> {
    if (typeof toolCallId !== "string" || toolCallId === "") {
      throw new Error("ask_user_questions_answer requires a toolCallId");
    }
    if (!Array.isArray(answers)) {
      throw new Error("ask_user_questions_answer requires an answers array");
    }
    const card = this.questionCards().get(toolCallId);
    if (!card) {
      throw new Error(`ask_user_questions was never asked with tool call id ${toolCallId}`);
    }
    if (card.answer !== null) {
      throw new Error(`ask_user_questions ${toolCallId} is already answered`);
    }
    const sanitized = sanitizeAskUserQuestionAnswers(card.questions, answers as AskUserQuestionAnswer[]);
    if (hasUnansweredRequired(card.questions, sanitized)) {
      throw new Error("A required question is unanswered");
    }
    const summary = formatAnswersSummary(card.questions, sanitized);
    const origin = buildMessageOriginEntryData(summary, { kind: "question-answer", toolCallId });
    this.pendingPromptOrigins.push(origin);
    if (!(await this.deliverAnswerPrompt(summary))) {
      this.pendingPromptOrigins = this.pendingPromptOrigins.filter((item) => item !== origin);
      throw new Error(`The answer for ${toolCallId} could not be sent to the agent`);
    }
    this.appendCustomEntry(
      ASK_USER_QUESTIONS_ANSWER_ENTRY_TYPE,
      buildAskUserQuestionsAnswerEntryData(toolCallId, sanitized),
    );
    this.emit({ type: "ask_user_questions_answer", toolCallId, answers: sanitized });
    log.info("ask_user_questions answered", { sessionId: this.sessionId, toolCallId });
    return { ok: true };
  }

  private deliverAnswerPrompt(summary: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      this.inner
        .prompt(summary, { preflightResult: (disposition) => resolve(disposition !== "handled") })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          log.warn("answer prompt failed", { sessionId: this.sessionId, error: message });
          resolve(false);
        });
    });
  }

  private consumePromptOrigin(event: { message?: unknown }): void {
    if (this.pendingPromptOrigins.length === 0) return;
    const cutoff = Date.now() - 10 * 60_000;
    this.pendingPromptOrigins = this.pendingPromptOrigins.filter((p) => p.timestamp > cutoff);
    if (this.pendingPromptOrigins.length === 0) return;
    const text = extractMessageText(
      !event.message ? ({ role: "user", content: [] } as AgentMessage) : (event.message as AgentMessage),
    );
    const matchedIdx = this.pendingPromptOrigins.findIndex((p) => text.startsWith(p.messagePrefix));
    const idx = matchedIdx !== -1 ? matchedIdx : this.pendingPromptOrigins.length === 1 ? 0 : -1;
    if (idx === -1) return;
    const consumed = this.pendingPromptOrigins.splice(idx, 1)[0];
    (event as { origin?: MessageOrigin }).origin = consumed.origin;
    void Promise.resolve().then(() => {
      try {
        if (!this._alive) return;
        this.inner.sessionManager.appendCustomEntry(MESSAGE_ORIGIN_ENTRY_TYPE, consumed);
      } catch (err) {
        log.warn("failed to append message origin entry", { sessionId: this.sessionId, error: String(err) });
      }
    });
  }

  effectiveSystemPrompt(): string {
    return this.systemPromptProvider ? this.systemPromptProvider() : (this.inner.systemPrompt ?? "");
  }

  displaySystemPrompt(): string {
    let language: "en" | "zh" = "en";
    try {
      language = readConfig().agent_language.language;
    } catch {}
    return translateSystemPrompt(this.effectiveSystemPrompt(), language);
  }

  private scheduleContextCompositionRefresh(): void {
    const refreshId = ++this.compositionRefreshId;
    this.compositionRefreshChain = this.compositionRefreshChain
      .then(async () => {
        if (refreshId !== this.compositionRefreshId || !this._alive) return;
        const agentState = this.inner.agent.state;
        const systemPrompt = this.effectiveSystemPrompt();
        const tools = agentState?.tools ?? [];
        const messages = agentState?.messages ?? [];
        const anchoredTotalTokens = this.getContextUsage()?.tokens ?? null;
        if (
          this.lastCompositionInput?.anchoredTotalTokens === anchoredTotalTokens &&
          this.lastCompositionInput.systemPrompt === systemPrompt &&
          this.lastCompositionInput.toolCount === tools.length &&
          this.lastCompositionInput.messageCount === messages.length
        ) {
          return;
        }
        let countTokens: TokenCounter;
        try {
          countTokens = await getContextTokenCounter();
        } catch {
          return;
        }
        if (refreshId !== this.compositionRefreshId || !this._alive) return;
        this.contextComposition = computeContextComposition({
          systemPrompt,
          tools,
          messages,
          anchoredTotalTokens,
          countTokens,
        });
        this.lastCompositionInput = {
          anchoredTotalTokens,
          systemPrompt,
          toolCount: tools.length,
          messageCount: messages.length,
        };
      })
      .catch((error) => {
        log.warn("context composition refresh failed", {
          sessionId: this.sessionId,
          error: String(error),
        });
      });
  }

  emitSuggestion(publication: SessionRuntimeSuggestion): void {
    this.emit({ type: "suggested_prompt", ...publication });
  }

  emitTreeUpdate(): void {
    if (!this._alive) return;
    try {
      const sm = this.inner.sessionManager;
      const treeEvent: SessionEvent = {
        type: "session_tree_update",
        tree: stripSessionInfoNodes(sm.getTree()),
        leafId: fallbackSessionLeafId(sm, sm.getLeafId()),
      };
      for (const l of this.listeners) {
        try {
          l(treeEvent);
        } catch {}
      }
    } catch (e) {
      log.warn("tree update emission failed", {
        sessionId: this.sessionId,
        error: String(e),
      });
    }
  }

  private logEmptyTerminalReply(event: Extract<SessionEvent, { type: "agent_end" }>): void {
    const messages = Array.isArray(event.messages) ? event.messages : [];
    const lastAssistant = [...messages]
      .reverse()
      .find(
        (message) => !!message && typeof message === "object" && (message as { role?: unknown }).role === "assistant",
      ) as { content?: unknown; stopReason?: unknown; usage?: unknown } | undefined;
    if (!lastAssistant || !Array.isArray(lastAssistant.content) || lastAssistant.content.length !== 0) return;

    const model = this.inner.model;
    log.warn("agent ended with an empty terminal assistant message", {
      sessionId: this.sessionId,
      provider: model?.provider ?? null,
      modelId: model?.id ?? null,
      stopReason: typeof lastAssistant.stopReason === "string" ? lastAssistant.stopReason : null,
      usage: lastAssistant.usage ?? null,
      messageCount: messages.length,
    });
  }

  private async deliverSessionNotify(): Promise<void> {
    const text = this.lastAssistantText;
    if (!text) return;
    const config = readSessionNotify(this.sessionId);
    if (!config) return;
    const channel = getChannel(config.channelId);
    if (!channel || channel.provider !== "wechat") return;
    const userId = channel.userId;
    if (!userId) return;

    let sessionName = "";
    try {
      sessionName = this.inner.sessionManager.getSessionName()?.trim() ?? "";
    } catch {}
    const taskName = sessionName || "Session notification";
    const notification: TaskNotification = {
      onSuccess: true,
      onError: false,
      onTimeout: false,
      channels: [{ type: "wechat", channelId: config.channelId, recipientId: userId }],
    };
    const payload: NotificationPayload = {
      taskId: this.sessionId,
      taskName,
      outcome: "success",
      text,
      detail: text,
    };
    try {
      await notify(notification, payload);
      log.debug("session reply notification delivered", {
        sessionId: this.sessionId,
        channelId: config.channelId,
        length: text.length,
      });
    } catch (err) {
      log.warn("session reply notification delivery failed", {
        sessionId: this.sessionId,
        channelId: config.channelId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private updateRunningState(event: SessionEvent): void {
    const before = this.isRunning();
    switch (event.type) {
      case "agent_start":
        this._running = true;
        break;
      case "agent_settled":
        this._running = false;
        break;
    }
    if (this.isRunning() !== before) notifyStatus("session");
  }

  private resetIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;

    const idleDestroyMs = sessionIdleDestroyMs();
    if (idleDestroyMs === null) return;
    if (this.isRunning()) return;

    this.idleTimer = setTimeout(() => {
      if (this.isRunning()) return;
      this.destroy();
    }, idleDestroyMs);
  }

  onEvent(listener: EventListener): () => void {
    this.listeners.push(listener);
    return () => {
      const i = this.listeners.indexOf(listener);
      if (i !== -1) this.listeners.splice(i, 1);
    };
  }

  onDestroy(cb: () => void): () => void {
    this.destroyCallbacks.add(cb);
    return () => this.destroyCallbacks.delete(cb);
  }

  snapshotPendingGates(): SessionEvent[] {
    return this.gates.snapshot();
  }

  publishSystemPromptChange(entryId: string, data: SystemPromptChangeEntryData): void {
    for (const batch of systemPromptBatchesFromChange({ entryId, data })) {
      this.announceSystemPromptBatch(batch);
    }
  }

  private announceSystemPromptBatch(batch: SystemPromptBatch): void {
    const event: SessionEvent = { type: "system_prompt_batch", batch };
    this.recentSystemPromptBatches.push(event);
    if (this.recentSystemPromptBatches.length > 100) this.recentSystemPromptBatches.shift();
    this.emit(event);
  }

  snapshotLiveSystemPromptBatches(): SessionEvent[] {
    return [...this.recentSystemPromptBatches];
  }

  async send(command: Record<string, unknown>, options: SendOptions = {}): Promise<unknown> {
    installLlmFetchAudit();
    return runWithLlmAuditContext(
      {
        sessionId: this.sessionId,
        source: this.source,
        ...(options.purpose ? { purpose: options.purpose } : {}),
        cwd: this.cwd,
        sessionName: this.inner.sessionManager.getSessionName() ?? null,
      },
      () => this.dispatch(command),
    );
  }

  private async stopTurnForSteer(): Promise<void> {
    this.gates.denyPending();
    const endSteer = beginSteerAbort(this.sessionId);
    try {
      await this.inner.abort();
    } finally {
      endSteer();
    }
    log.info("steer stopped the running turn", { sessionId: this.sessionId });
  }

  private promptText(message: unknown): string {
    return expandMessageSkillCommands(message as string, this.skillSources);
  }

  private startPrompt(command: Record<string, unknown>): void {
    const images = command.images as Array<{ type: "image"; data: string; mimeType: string }> | undefined;
    this.inner
      .prompt(this.promptText(command.message), images?.length ? { images } : undefined)
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        log.warn("prompt failed", { sessionId: this.sessionId, error });
        this.pendingPromptOrigins = [];
        for (const l of this.listeners) {
          try {
            l({ type: "prompt_failed", error: message });
          } catch {}
        }
      });
  }

  private recordPromptOrigin(command: Record<string, unknown>): void {
    const rawOrigin = (command as { origin?: unknown }).origin;
    if (rawOrigin === undefined) return;
    const origin = isMessageOrigin(rawOrigin) ? rawOrigin : normalizeMessageOrigin(rawOrigin);
    if (origin.kind === "web") return;
    this.pendingPromptOrigins.push(buildMessageOriginEntryData(command.message as string, origin));
  }

  private async dispatch(command: Record<string, unknown>): Promise<unknown> {
    this.resetIdleTimer();
    const type = command.type as string;
    log.debug("agent command dispatch", { sessionId: this.sessionId, type });

    switch (type) {
      case "prompt": {
        this.recordPromptOrigin(command);
        this.startPrompt(command);
        return null;
      }

      case "abort":
        if (this.source !== "subagent") {
          stopAllSubagentTasksForParent(this.sessionId, SUBAGENT_PARENT_STOPPED);
        }
        await this.inner.abort();
        return null;

      case "compact": {
        if (this.compactInFlight || this.isRunning() || this.inner.isStreaming || this.inner.isCompacting) {
          throw new Error("Agent is busy; wait for the current operation to finish before compacting.");
        }
        this.compactInFlight = true;
        notifyStatus("session");
        try {
          const result = await this.inner.compact();
          log.info("manual compact completed", {
            sessionId: this.sessionId,
            tokensBefore: result.tokensBefore,
            summaryLength: result.summary.length,
          });
          return {
            summary: result.summary,
            firstKeptEntryId: result.firstKeptEntryId,
            tokensBefore: result.tokensBefore,
            estimatedTokensAfter: result.estimatedTokensAfter,
            usage: result.usage
              ? {
                  input: result.usage.input,
                  output: result.usage.output,
                  cacheRead: result.usage.cacheRead,
                  cacheWrite: result.usage.cacheWrite,
                  totalTokens: result.usage.totalTokens,
                  cost: {
                    input: result.usage.cost.input,
                    output: result.usage.cost.output,
                    cacheRead: result.usage.cost.cacheRead,
                    cacheWrite: result.usage.cost.cacheWrite,
                    total: result.usage.cost.total,
                  },
                }
              : undefined,
          };
        } finally {
          this.compactInFlight = false;
          notifyStatus("session");
        }
      }

      case "get_state": {
        const model = this.inner.model;
        const contextUsage = this.inner.getContextUsage();
        const isStreaming = this.inner.isStreaming;
        const isCompacting = this.compactInFlight || this.inner.isCompacting;
        const isRunning = this.isRunning();
        if (!this.contextComposition) await this.compositionRefreshChain;
        return {
          sessionId: this.inner.sessionId,
          sessionFile: this.inner.sessionFile ?? "",
          isStreaming,
          isCompacting,
          isRunning,
          phase: isCompacting ? "compacting" : isRunning ? "streaming" : null,
          model: model ? { id: model.id, provider: model.provider } : undefined,
          messageCount: 0,
          pendingMessageCount: 0,
          contextUsage: contextUsage
            ? { percent: contextUsage.percent, contextWindow: contextUsage.contextWindow, tokens: contextUsage.tokens }
            : null,
          contextComposition: this.contextComposition,
          systemPrompt: this.displaySystemPrompt(),
          promptInjections: promptInjectionsToRender(this.promptInjections.list()),
          thinkingLevel: this.inner.agent.state?.thinkingLevel ?? "off",
          sandboxPolicy: this.sandboxPolicy,
          background: this.isBackgroundSession,
          executionOwnership: this.executionOwnership,
          toolNames: this.toolSelection,
          autoRetryEnabled: this.inner.autoRetryEnabled,
        };
      }

      case "set_auto_retry": {
        const enabled = command.enabled;
        if (typeof enabled !== "boolean") {
          throw new Error(`Auto retry needs a boolean enabled flag, got ${String(enabled)}`);
        }
        this.inner.setAutoRetryEnabled(enabled);
        return { enabled: this.inner.autoRetryEnabled };
      }

      case "set_model": {
        const { provider, modelId } = command as { provider: string; modelId: string };
        const runtime = this.inner.modelRuntime;
        const model = await getModelWithModelsRefresh(runtime, provider, modelId);
        if (!model) throw new Error(`Model not found: ${provider}/${modelId}`);
        await this.inner.setModel(model);
        return { id: model.id, provider: model.provider };
      }
      case "navigate_tree": {
        const result = await this.inner.navigateTree(
          command.targetId as string,
          command.summarize === true ? { summarize: true } : {},
        );
        if (!result.cancelled) {
          this.applyActiveTools();
          this.scheduleContextCompositionRefresh();
        }
        log.info("navigate tree completed", {
          sessionId: this.sessionId,
          targetId: command.targetId,
          cancelled: result.cancelled,
        });
        return { cancelled: result.cancelled };
      }

      case "set_thinking_level": {
        const level = command.level as string;
        this.inner.setThinkingLevel(level);
        if (
          level === "xhigh" &&
          (this.inner.model as { compat?: { thinkingFormat?: string } } | null)?.compat?.thinkingFormat ===
            "deepseek" &&
          this.inner.agent?.state
        ) {
          this.inner.agent.state.thinkingLevel = "xhigh";
        }
        return null;
      }

      case "steer": {
        const steerImages = command.images as Array<{ type: "image"; data: string; mimeType: string }> | undefined;
        this.recordPromptOrigin(command);
        if (this.inner.isStreaming) {
          await this.stopTurnForSteer();
          this.startPrompt(command);
          return null;
        }
        await this.inner.steer(this.promptText(command.message), steerImages?.length ? steerImages : undefined);
        return null;
      }

      case "follow_up": {
        const followImages = command.images as Array<{ type: "image"; data: string; mimeType: string }> | undefined;
        this.recordPromptOrigin(command);
        await this.inner.followUp(this.promptText(command.message), followImages?.length ? followImages : undefined);
        return null;
      }

      case "get_context_composition":
        if (!this.contextComposition) await this.compositionRefreshChain;
        return this.contextComposition;

      case "append_session_info":
        this.appendSessionInfo(command.name as string);
        return null;

      case "append_custom_entry":
        this.appendCustomEntry(command.customType as string, command.data);
        return null;

      case PROMPT_INJECTION_COMMAND:
        return runPromptInjectionAction(this.promptInjections, command);

      case "get_tools": {
        const all: ToolInfo[] = this.inner.getAllTools();
        const active = new Set<string>(this.inner.getActiveToolNames());
        return all
          .filter((t) => isDeclarableTool(t) || (t.exposure !== "hidden" && active.has(t.name)))
          .map((t) => ({
            name: t.name,
            description: t.description,
            active: active.has(t.name),
            exposure: t.exposure,
            parameters: t.parameters,
          }));
      }

      case "set_tools": {
        const toolNames = command.toolNames as ToolSelection;
        this.setToolSelection(toolNames);
        this.applyActiveTools();
        if (this.persistsSessionConfig && !writeSessionToolSelection(this.sessionId, toolNames)) {
          log.warn("failed to persist session tool selection", { sessionId: this.sessionId });
        }
        return null;
      }

      case "set_sandbox_mode": {
        const mode = command.mode;
        if (!isSandboxMode(mode)) {
          throw new Error(`Unknown sandbox mode: ${String(mode)}`);
        }
        return { policy: this.applySandboxMode(mode) };
      }

      case "permission_decision": {
        const toolCallId = command.toolCallId as string;
        const resolved = this.gates.resolvePermission(toolCallId, command.decision);
        return { resolved };
      }

      case "ask_user_questions_answer":
        return this.answerQuestions(command.toolCallId as string, command.answers);

      default:
        throw new Error(`Unsupported command: ${type}`);
    }
  }

  destroy(): void {
    if (!this._alive) return;
    this._alive = false;
    this._running = false;
    forgetWorktreeSignals(this.sessionId);
    forgetSystemPromptChangeBaseline(this.sessionId);
    this.recentSystemPromptBatches = [];
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.unsubscribe?.();
    for (const cb of this.destroyCallbacks) {
      try {
        cb();
      } catch (error) {
        log.warn("agent destroy callback failed", {
          sessionId: this.sessionId,
          error: String(error),
        });
      }
    }
    this.destroyCallbacks.clear();
    this.gates.invalidateAll();
    log.info("agent wrapper destroyed", {
      sessionId: this.sessionId,
      sessionFile: this.sessionFile || undefined,
    });
  }
}

function extractAssistantBodyText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const m = message as { role?: unknown; content?: unknown; stopReason?: unknown };
  if (m.role !== "assistant") return "";
  if (m.stopReason === "error") return "";
  const content = m.content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block as { type?: unknown; text?: unknown };
    if (b.type === "text" && typeof b.text === "string" && b.text.trim()) {
      parts.push(b.text.trim());
    }
  }
  return parts.join("\n\n");
}

declare global {
  var __piStartLocks: Map<string, Promise<StartedSessionRuntime>> | undefined;
}

interface StartedSessionRuntime {
  session: SessionRuntime;
  realSessionId: string;
}

function getLocks(): Map<string, Promise<StartedSessionRuntime>> {
  if (!globalThis.__piStartLocks) globalThis.__piStartLocks = new Map();
  return globalThis.__piStartLocks;
}

export { getRpcSession, listRunningRpcSessions } from "./session-registry";
export { runTurnRpcSession, type RunTurnRpcSpec } from "./turn/rpc-factory";

type RpcThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface StartRpcSessionOptions {
  model?: { provider: string; modelId: string };
  thinkingLevel?: RpcThinkingLevel;
  allowedToolNames?: string[];
  systemPromptPrefix?: string;
  systemPromptOverride?: string;
  stripDefaultSystemPromptSections?: boolean;
  persistToolSelection?: boolean;
  parentSessionId?: string;
  permissionMode?: LegacyPermissionMode | SandboxPolicy;
  sandboxPolicy?: SandboxPolicy;
  assistant?: boolean;
  executionOwnership?: ExecutionOwnership;
  channelId?: string;
}

export async function startRpcSession(
  sessionId: string,
  sessionFile: string,
  cwd: string,
  toolNames?: ToolSelection,
  source: RuntimeSessionSource = "user",
  options: StartRpcSessionOptions = {},
): Promise<StartedSessionRuntime> {
  const callerOwned = options.executionOwnership === "caller";
  let effectiveToolNames: ToolSelection =
    toolNames !== undefined
      ? toolNames
      : sessionFile && !callerOwned
        ? (readSessionToolSelection(sessionId) ?? resolveCwdToolSelection(cwd))
        : resolveCwdToolSelection(cwd);
  if (effectiveToolNames !== "all") effectiveToolNames = migrateToolNames(effectiveToolNames);
  if (toolNames === undefined) {
    log.info("tool selection resolved for session start", {
      sessionId,
      sessionFile: sessionFile || undefined,
      requested: "unspecified",
      effectiveCount: effectiveToolNames === "all" ? "all" : effectiveToolNames.length,
    });
  }
  const registry = getRegistry();
  const locks = getLocks();
  const startedAt = Date.now();

  const existing = registry.get(sessionId);
  if (existing?.isAlive()) {
    log.debug("reuse live agent session", { sessionId });
    return { session: existing, realSessionId: sessionId };
  }

  const inflight = locks.get(sessionId);
  if (inflight) {
    log.debug("reuse inflight agent session start", { sessionId });
    return inflight;
  }

  const starting = (async () => {
    log.info("start agent session", {
      sessionId,
      sessionFile: sessionFile || undefined,
      cwd,
      requestedToolCount: effectiveToolNames === "all" ? "all" : effectiveToolNames?.length,
    });
    const { SessionManager, getAgentDir } = await import("@earendil-works/pi-coding-agent");
    const agentDir = getAgentDir();

    installLlmFetchAudit();
    const modelRuntime = getAuditModelRuntime(
      await ModelRuntime.create({
        authPath: path.join(agentDir, "auth.json"),
        modelsPath: path.join(agentDir, "models.json"),
      }),
    );
    const requestedModel = options.model
      ? await getModelWithModelsRefresh(modelRuntime, options.model.provider, options.model.modelId)
      : undefined;
    if (options.model && !requestedModel) {
      throw new Error(`Model not found: ${options.model.provider}/${options.model.modelId}`);
    }

    const sessionManager = sessionFile
      ? SessionManager.open(sessionFile, undefined)
      : SessionManager.create(
          cwd,
          undefined,
          options.parentSessionId ? { parentSession: options.parentSessionId } : undefined,
        );
    const isNewSession = !sessionFile;
    const restoredPrompt = isNewSession ? "" : persistedSystemPrompt(sessionManager);
    const assistantSession = options.assistant === true;
    const systemPromptOverride = assistantSession ? ASSISTANT_SYSTEM_PROMPT : options.systemPromptOverride;

    let capturedSessionId: string | null = null;
    const capturedSource: WebToolSource = source;
    const wrapperRef: { current: AgentSessionWrapper | null } = { current: null };
    const shellPolicy = () => wrapperRef.current?.sandboxPolicy ?? null;
    const fencedPolicy = () => resolveSandboxPolicy(wrapperRef.current?.sandboxPolicy ?? DEFAULT_SANDBOX_POLICY, cwd);
    const askSandboxEscalation: EscalationAsker = async (ask) => {
      const w = wrapperRef.current;
      if (!w) return { decision: "deny", reason: "Denied: nobody could approve this request." };
      return w.gates.runPermissionGate({
        toolCallId: ask.toolCallId,
        kind: "escalation",
        command: ask.subject,
        deniedSubject: sandboxEscalationSubject(ask.targetMode),
        targetMode: ask.targetMode,
        justification: ask.justification,
        ...(ask.signal ? { signal: ask.signal } : {}),
      });
    };
    let memoryPromptBlock: string | null = null;
    let visualRepliesEnabled = false;
    let disabledSkillPaths = new Set<string>();
    let agentLanguage: "en" | "zh" = "en";
    try {
      const cfg = readConfig();
      agentLanguage = cfg.agent_language.language;
      disabledSkillPaths = new Set(cfg.disabled_skills[cwd] ?? []);
      const memory = resolveMemoryInjectionForSession(cwd, cfg.memory.enabled === true);
      memoryPromptBlock = memory.block;
      visualRepliesEnabled = cfg.visual_replies.enabled === true;
    } catch {}
    const promptChannel: SystemPromptChannel = systemPromptOverride
      ? "override"
      : options.systemPromptPrefix
        ? "prefix"
        : "default";
    const contextFiles = loadProjectContextFiles({ cwd, agentDir });
    let promptSkills: ReturnType<typeof filterPiWorkSkills> = [];
    const sessionHasSystemPromptChangeEntry = (wrapper: AgentSessionWrapper): boolean =>
      activePathHasSystemPromptChangeEntry(wrapper.inner.sessionManager);
    const currentPromptConfig = (): {
      language: "en" | "zh";
      piDocsEnabled: boolean;
      appendEnabled: boolean;
    } => {
      try {
        const cfg = readConfig();
        return {
          language: cfg.agent_language.language,
          piDocsEnabled: cfg.load_pi_docs,
          appendEnabled: cfg.append_system.enabled,
        };
      } catch {
        return { language: agentLanguage, piDocsEnabled: true, appendEnabled: true };
      }
    };
    const channelOptions = (): SystemPromptChannelOptions => ({
      channel: promptChannel,
      prefix: options.systemPromptPrefix ?? null,
      overrideText: systemPromptOverride ?? null,
      stripDefaultSections: Boolean(options.stripDefaultSystemPromptSections),
    });
    let promptSession: AgentSessionLike | null = null;
    const promptToolNames = (): string[] => {
      if (!promptSession) return [];
      const names = mergeActiveToolNames(effectiveToolNames, promptSession.getAllTools(), []);
      if (!options.allowedToolNames) return names;
      const allowed = new Set(options.allowedToolNames);
      return names.filter((name) => allowed.has(name));
    };
    const renderCurrentPrompt = () => {
      const cfg = currentPromptConfig();
      const rendered = renderRequestSystemPrompt(channelOptions(), {
        cwd,
        toolNames: promptToolNames(),
        skills: promptSkills,
        contextFiles,
        sandboxPolicy: fencedPolicy(),
        memoryBlock: memoryPromptBlock,
        visualReplies: visualRepliesEnabled,
        language: cfg.language,
        piDocsEnabled: cfg.piDocsEnabled,
        appendBase:
          promptChannel === "default" && cfg.appendEnabled ? loadAppendSystemPromptBase({ cwd, agentDir }) : [],
        injections: promptInjectionsToRender(wrapperRef.current?.promptInjections.list() ?? []),
        hidePromptWhenNoTools: effectiveToolNames !== "all",
      });
      return { ...rendered, language: cfg.language };
    };
    const promptRequests = new SystemPromptRequestProjection<
      { role: string },
      ReturnType<typeof renderCurrentPrompt>
    >();
    let pendingPromptEffects: (() => void) | null = null;
    const loaderOptions: ConstructorParameters<typeof DefaultResourceLoader>[0] = {
      cwd,
      agentDir,
      noSkills: promptChannel !== "default",
      extensionsOverride: rewriteExtensionToolExposures,
      extensionFactories: [
        ...builtinExtensionFactories({ toolSearchGuidance: { visualReplies: visualRepliesEnabled } }),
        (pi) => {
          pi.on("context_with_system", (event) => {
            const projection = promptRequests.project(event.messages, () => renderCurrentPrompt());
            if (projection.fresh) {
              const rendered = projection.rendered;
              pendingPromptEffects = () => {
                const wrapper = wrapperRef.current;
                if (!wrapper) return;
                wrapper.promptInjections.endRequest();
                try {
                  const entry = detectSystemPromptChange({
                    sessionId: wrapper.sessionId,
                    channel: promptChannel,
                    language: rendered.language,
                    finalSystemPrompt: rendered.text,
                    structured: rendered.segments,
                    hasExistingEntry: () => sessionHasSystemPromptChangeEntry(wrapper),
                    historicalPrompt: () => restoredPrompt,
                  });
                  if (entry) {
                    let entryId = `${wrapper.sessionId}:system-prompt-change:${Date.now()}:${++systemPromptChangeFallbackCounter}`;
                    try {
                      const appendedId = wrapper.inner.sessionManager.appendCustomEntry(
                        SYSTEM_PROMPT_CHANGE_ENTRY_TYPE,
                        entry,
                      );
                      if (typeof appendedId === "string" && appendedId) entryId = appendedId;
                    } catch (error) {
                      log.warn("failed to append system prompt change entry", {
                        sessionId: wrapper.sessionId,
                        error: String(error),
                      });
                    }
                    wrapper.publishSystemPromptChange(entryId, entry);
                  }
                } catch (error) {
                  log.warn("failed to detect system prompt change", {
                    sessionId: wrapper.sessionId,
                    error: String(error),
                  });
                }
              };
            }
            return { messages: projection.messages as typeof event.messages };
          });
          pi.on("before_provider_request", () => {
            const effects = pendingPromptEffects;
            pendingPromptEffects = null;
            effects?.();
          });
        },
        (pi) => {
          pi.on("tool_call", async (event) => {
            const isShellCall = isToolCallEventType("bash", event) || isToolCallEventType("powershell", event);
            if (!isShellCall) return;
            const selfKill = matchSelfKillCommand(event.input.command);
            if (!selfKill) return;
            log.warn("self-protection blocked shell command", {
              command: event.input.command,
              reason: selfKill.reason,
            });
            return {
              block: true,
              reason: `The command was blocked by self-protection: ${selfKill.reason}. Don't try it again and tell the user what you want to do.`,
            };
          });
        },
        (pi) => {
          registerAgentLoopPromptInjectionHooks(
            {
              onToolResult: (handler) => pi.on("tool_result", handler),
              onTurnEnd: (handler) => pi.on("turn_end", handler),
            },
            {
              resolveTarget: () => wrapperRef.current?.promptInjections,
              onError: (hook, error) =>
                log.warn("prompt injection hook failed", {
                  sessionId: capturedSessionId ?? undefined,
                  hook,
                  error: String(error),
                }),
            },
          );
        },
        (pi) => {
          pi.on("tool_result", (event) => {
            const w = wrapperRef.current;
            if (!w) return;
            stopTurnAfterQuestions({
              toolName: event.toolName,
              isError: event.isError,
              isTurnRunning: w.inner.isStreaming,
              batchToolCallCount: countBatchToolCalls(w.inner.agent?.state?.messages),
              abort: () => {
                log.info("ask_user_questions stopped a mixed tool batch", {
                  sessionId: capturedSessionId,
                  toolCallId: event.toolCallId,
                });
                void w.inner.abort();
              },
            });
          });
        },
        (pi) => {
          pi.on("message_end", (event) => {
            const ev = event as {
              message?: {
                role?: string;
                provider?: string;
                model?: string;
                api?: string;
                usage?: {
                  input?: number;
                  output?: number;
                  cacheRead?: number;
                  cacheWrite?: number;
                  totalTokens?: number;
                  cost?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; total?: number };
                };
                timestamp?: number;
                stopReason?: string;
                errorMessage?: string;
              };
            };
            const msg = ev.message;
            if (!msg || msg.role !== "assistant") return;
            if (!capturedSessionId) return;
            const finalizedAt = msg.timestamp ?? Date.now();
            const hookAt = Date.now();
            const u = msg.usage ?? {};
            const c = u.cost ?? {};
            const input = u.input ?? 0;
            const output = u.output ?? 0;
            const read = u.cacheRead ?? 0;
            const write = u.cacheWrite ?? 0;
            const costIn = c.input ?? 0;
            const costOut = c.output ?? 0;
            const costRead = c.cacheRead ?? 0;
            const costWrite = c.cacheWrite ?? 0;
            const costTotal = c.total ?? costIn + costOut + costRead + costWrite;
            try {
              recordCall({
                sessionId: capturedSessionId,
                messageId: String(finalizedAt),
                source: capturedSource,
                provider: msg.provider ?? "unknown",
                modelId: msg.model ?? "unknown",
                api: msg.api ?? null,
                ts: finalizedAt,
                inputTokens: input,
                outputTokens: output,
                cacheReadTokens: read,
                cacheWriteTokens: write,
                costInput: costIn,
                costOutput: costOut,
                costRead,
                costWrite,
                costTotal,
                durationMs: Math.max(0, hookAt - finalizedAt),
                error: msg.stopReason === "error" ? (msg.errorMessage ?? "error") : null,
              });
              announceTokenUsage();
            } catch (e) {
              log.warn("token-audit record failed", {
                sessionId: capturedSessionId,
                error: String(e),
              });
            }
          });
        },
      ],
    };
    const resourceLoader = new DefaultResourceLoader(loaderOptions);
    await resourceLoader.reload();
    promptSkills =
      promptChannel === "default" ? filterPiWorkSkills(resourceLoader.getSkills().skills, disabledSkillPaths) : [];

    const { session: inner } = await createAgentSession({
      cwd,
      agentDir,
      sessionManager,
      modelRuntime,
      resourceLoader,
      ...(requestedModel ? { model: requestedModel } : {}),
      ...(options.thinkingLevel ? { thinkingLevel: options.thinkingLevel } : {}),
      customTools: [
        createPiWorkBashTool(cwd, { sandboxPolicy: shellPolicy, escalation: askSandboxEscalation }),
        createPiWorkPowerShellTool(cwd, { sandboxPolicy: shellPolicy, escalation: askSandboxEscalation }),
        createPiWorkReadTool(cwd, fencedPolicy),
        createPiWorkEditTool(cwd, fencedPolicy, { escalation: askSandboxEscalation }),
        createPiWorkWriteTool(cwd, fencedPolicy, { escalation: askSandboxEscalation }),
        waitCommandTool,
        ...(capturedSource === "subagent" ? [] : [subagentTool]),
        ...webTools,
        ...buildAskUserQuestionsTool({
          postQuestions: (toolCallId, questions) => {
            const w = wrapperRef.current;
            if (!w) {
              throw new Error("ask_user_questions wrapper not initialized");
            }
            w.postQuestions(toolCallId, questions);
          },
          source: capturedSource,
        }),
        celebrateTool,
        ...piWorkTools,
        ...(visualRepliesEnabled ? [piWorkUiTool] : []),
      ],
      ...(options.allowedToolNames ? { tools: options.allowedToolNames } : {}),
      excludeTools: [...agentToolDenylist(process.platform)],
    });
    promptSession = inner;
    capturedSessionId = inner.sessionId as string;

    if (isNewSession && assistantSession) {
      inner.sessionManager.appendCustomEntry(ASSISTANT_SESSION_ENTRY_TYPE, buildAssistantSessionMarkerData());
    }

    if (isNewSession) {
      inner.sessionManager.appendCustomEntry(
        SESSION_SOURCE_ENTRY_TYPE,
        buildSessionSourceMarkerData(runtimeSourceToSessionSource(capturedSource), options.channelId),
      );
    }

    if (isNewSession) {
      invalidateSessionListCache();
    }

    if (options.allowedToolNames) restoreTranscriptToolLoadout(inner);
    if (effectiveToolNames === "all" || Array.isArray(effectiveToolNames)) {
      applySessionToolSelection(inner, effectiveToolNames, { allowedToolNames: options.allowedToolNames });
    }

    const background = isBackgroundSessionSource(source);
    const requestedPolicy = parseSandboxPolicyInput(options.permissionMode);
    const sandboxPolicy = isSandboxPolicy(options.sandboxPolicy)
      ? options.sandboxPolicy
      : (requestedPolicy ??
        (background || callerOwned ? { ...DEFAULT_SANDBOX_POLICY } : readSessionSandboxPolicy(inner.sessionId)));
    const wrapper = new AgentSessionWrapper(inner, source, cwd, sandboxPolicy, {
      systemPromptProvider: () => {
        const projected = promptRequests.lastProjectedPrompt();
        if (projected !== null) return projected;
        return renderCurrentPrompt().text;
      },
      background,
      skillSources: promptSkills,
      ...(callerOwned ? { executionOwnership: "caller" as const } : {}),
      ...(options.allowedToolNames ? { allowedToolNames: options.allowedToolNames } : {}),
    });
    wrapper.setToolSelection(effectiveToolNames);
    wrapperRef.current = wrapper;
    wrapper.start();

    const realSessionId = inner.sessionId as string;
    const realSessionFile = inner.sessionFile as string | undefined;
    if (realSessionFile) cacheSessionPath(realSessionId, realSessionFile);
    if (options.persistToolSelection !== false && !callerOwned) {
      writeSessionToolSelection(realSessionId, effectiveToolNames);
    }
    if (
      !background &&
      !callerOwned &&
      options.sandboxPolicy &&
      !writeSessionSandboxPolicy(realSessionId, sandboxPolicy)
    ) {
      log.warn("failed to persist session sandbox policy", { sessionId: realSessionId });
    }

    wrapper.onDestroy(() => {
      unregisterSessionRuntime(realSessionId);
    });
    registerSessionRuntime(realSessionId, wrapper);

    log.info("agent session started", {
      sessionId,
      realSessionId,
      sessionFile: realSessionFile,
      durationMs: elapsedMs(startedAt),
    });
    return { session: wrapper, realSessionId };
  })()
    .catch((error) => {
      log.error("agent session start failed", {
        sessionId,
        sessionFile: sessionFile || undefined,
        cwd,
        error,
        durationMs: elapsedMs(startedAt),
      });
      throw error;
    })
    .finally(() => locks.delete(sessionId));

  locks.set(sessionId, starting);
  return starting;
}
