import { listAllSessionsHeaderOnly, readSessionDetails } from "@/lib/server/session-reader";
import { getRpcSession, listRunningRpcSessions } from "@/lib/server/session-registry";
import type { AgentMessage, AssistantMessage, SessionContext } from "@/lib/shared/types";
import { truncate } from "./text";

function messageText(msg: AgentMessage): string {
  const content = (msg as { content: unknown }).content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    const parts = content
      .filter((block) => typeof block === "object" && block !== null && (block as { type?: string }).type === "text")
      .map((block) => (block as { text?: unknown }).text)
      .filter((t): t is string => typeof t === "string");
    return parts.join("\n").trim();
  }
  return "";
}

export interface RecentSessionSummary {
  id: string;
  name: string;
  firstUserMessage: string;
}

export interface ListRecentSessionsDetails {
  capability: "list_recent_sessions";
  sessions: RecentSessionSummary[];
  limit: number;
  count: number;
}

export async function listRecentSessions(limit = 10) {
  const normalizedLimit = Math.min(Math.max(Math.trunc(limit), 1), 50);
  const sessions = (await listAllSessionsHeaderOnly()).slice(0, normalizedLimit).map((session) => ({
    id: session.id,
    name: session.name ?? "",
    firstUserMessage: truncate(session.firstMessage ?? ""),
  }));
  const details: ListRecentSessionsDetails = {
    capability: "list_recent_sessions",
    sessions,
    limit: normalizedLimit,
    count: sessions.length,
  };
  const text =
    sessions.length === 0
      ? "No sessions found."
      : `Recent sessions (${sessions.length}):\n${sessions.map((s, i) => `${i + 1}. id=${s.id}\n   name=${s.name || "(unnamed)"}\n   firstUserMessage=${s.firstUserMessage || "(none)"}`).join("\n")}`;
  return { content: [{ type: "text" as const, text }], details };
}

export interface ListActiveSessionsDetails {
  capability: "list_active_sessions";
  sessionIds: string[];
  running: string[];
  count: number;
}

export function listActiveSessions() {
  const entries = listRunningRpcSessions();
  const sessionIds = entries.map((e) => e.id);
  const running = entries.filter((e) => e.running).map((e) => e.id);
  const count = sessionIds.length;

  const lines = entries.map((e) => `- ${e.id}${e.running ? " (running)" : ""}`);
  const text =
    count === 0
      ? "No sessions are currently loaded in memory."
      : `Active sessions in memory (${count})${running.length ? `, ${running.length} running` : ""}:\n${lines.join("\n")}`;

  return {
    content: [{ type: "text" as const, text }],
    details: { capability: "list_active_sessions", sessionIds, running, count } satisfies ListActiveSessionsDetails,
  };
}

export interface CompactionInfo {
  count: number;
  lastTokensBefore: number | null;
  lastSummary: string | null;
}

export interface GetSessionInfoDetails {
  capability: "get_session_info";
  sessionId: string;
  sessionName: string;
  cwd: string;
  created: string | null;
  modified: string | null;
  messageCount: number;
  model: { provider: string; modelId: string } | null;
  thinkingLevel: string;
  firstUserMessage: string;
  lastAssistantMessage: string;
  lastAssistantStatus: { stopReason: string | null; error: string | null };
  totalUsage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    cost: number;
  };
  compaction: CompactionInfo;
  parentSessionId: string | undefined;
  alive: boolean;
  running: boolean;
  error?: string;
}

function sessionInfoPayload(
  sessionId: string,
  details: Awaited<ReturnType<typeof readSessionDetails>>,
): GetSessionInfoDetails {
  const wrapper = getRpcSession(sessionId);
  const alive = wrapper?.isAlive() ?? false;
  const running = wrapper?.isRunning() ?? false;
  const info = details?.info ?? null;
  const context: SessionContext = details?.context ?? {
    messages: [] as AgentMessage[],
    entryIds: [],
    entryTimestamps: [],
    thinkingLevel: "off",
    model: null,
    compactionPoints: [],
  };

  const messages = context.messages ?? [];
  const firstUser = messages.find((m) => m.role === "user");
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant") as AssistantMessage | undefined;

  let input = 0,
    output = 0,
    cacheRead = 0,
    cacheWrite = 0,
    cost = 0;
  for (const msg of messages) {
    if (msg.role !== "assistant") continue;
    const u = (msg as AssistantMessage).usage;
    if (!u) continue;
    input += u.input ?? 0;
    output += u.output ?? 0;
    cacheRead += u.cacheRead ?? 0;
    cacheWrite += u.cacheWrite ?? 0;
    cost += u.cost?.total ?? 0;
  }

  const points = context.compactionPoints ?? [];
  const lastPoint = points[points.length - 1];

  return {
    capability: "get_session_info",
    sessionId,
    sessionName: info?.name ?? "",
    cwd: info?.cwd ?? "",
    created: info?.created ?? null,
    modified: info?.modified ?? null,
    messageCount: info?.messageCount ?? messages.length,
    model: context.model ?? null,
    thinkingLevel: context.thinkingLevel ?? "off",
    firstUserMessage: firstUser ? truncate(messageText(firstUser)) : "",
    lastAssistantMessage: lastAssistant ? truncate(messageText(lastAssistant)) : "",
    lastAssistantStatus: {
      stopReason: lastAssistant?.stopReason ?? null,
      error: lastAssistant?.errorMessage ?? null,
    },
    totalUsage: {
      inputTokens: input,
      outputTokens: output,
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
      cost,
    },
    compaction: {
      count: points.length,
      lastTokensBefore: lastPoint?.tokensBefore ?? null,
      lastSummary: lastPoint ? truncate(lastPoint.summary) : null,
    },
    parentSessionId: info?.parentSessionId,
    alive,
    running,
  };
}

function sessionInfoText(d: GetSessionInfoDetails): string {
  const model = d.model ? `${d.model.provider}/${d.model.modelId}` : "unknown";
  const status = d.lastAssistantStatus.error
    ? `error: ${d.lastAssistantStatus.error}`
    : (d.lastAssistantStatus.stopReason ?? "n/a");

  const lines: string[] = [
    `sessionId: ${d.sessionId}`,
    `sessionName: ${d.sessionName || "(unnamed)"}`,
    `cwd: ${d.cwd || "(unknown)"}`,
    `created: ${d.created ?? "(unknown)"}`,
    `modified: ${d.modified ?? "(unknown)"}`,
    `messageCount: ${d.messageCount}`,
    `model: ${model}`,
    `thinkingLevel: ${d.thinkingLevel}`,
    `state: ${d.alive ? (d.running ? "running" : "loaded (idle)") : "not in memory"}`,
    `totalTokens: input=${d.totalUsage.inputTokens} output=${d.totalUsage.outputTokens} cacheRead=${d.totalUsage.cacheReadTokens} cacheWrite=${d.totalUsage.cacheWriteTokens} cost=${d.totalUsage.cost.toFixed(6)}`,
    `compactionCount: ${d.compaction.count}${d.compaction.lastTokensBefore != null ? ` (lastTokensBefore=${d.compaction.lastTokensBefore})` : ""}`,
    `lastAssistantStatus: ${status}`,
  ];
  if (d.parentSessionId) lines.push(`parentSessionId: ${d.parentSessionId}`);
  lines.push("");
  lines.push(`firstUserMessage:\n${d.firstUserMessage || "(none)"}`);
  lines.push("");
  lines.push(`lastAssistantMessage:\n${d.lastAssistantMessage || "(none)"}`);
  if (d.compaction.lastSummary) {
    lines.push("");
    lines.push(`lastCompactionSummary:\n${d.compaction.lastSummary}`);
  }
  return lines.join("\n");
}

export async function getSessionInfo(sessionId: string) {
  const details = await readSessionDetails(sessionId);
  if (!details) {
    const notFound: GetSessionInfoDetails = {
      capability: "get_session_info",
      sessionId,
      sessionName: "",
      cwd: "",
      created: null,
      modified: null,
      messageCount: 0,
      model: null,
      thinkingLevel: "off",
      firstUserMessage: "",
      lastAssistantMessage: "",
      lastAssistantStatus: { stopReason: null, error: null },
      totalUsage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cost: 0 },
      compaction: { count: 0, lastTokensBefore: null, lastSummary: null },
      parentSessionId: undefined,
      alive: false,
      running: false,
      error: "not_found",
    };
    return {
      content: [{ type: "text" as const, text: `Error: session not found: ${sessionId}` }],
      details: notFound,
    };
  }
  const payload = sessionInfoPayload(sessionId, details);
  return { content: [{ type: "text" as const, text: sessionInfoText(payload) }], details: payload };
}
