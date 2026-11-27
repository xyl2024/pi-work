"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Plus, Send, Square } from "lucide-react";
import { MessageView } from "@/components/chat/MessageView";
import { ModelPickerModal } from "@/components/chat/ModelPickerModal";
import { PermissionDialog } from "@/components/chat/PermissionDialog";
import { StreamingBubble } from "@/components/chat/StreamingBubble";
import { StreamingMessageViewport } from "@/components/chat/StreamingMessageViewport";
import { useScrollFollow } from "@/components/chat/chat-window/hooks/useScrollFollow";
import { CollapseNonceProvider } from "@/components/chat/message-view/context";
import {
  endStreaming,
  flushStreamingUpdateSync,
  getStreamingSnapshot,
  scheduleStreamingUpdate,
  startStreaming,
} from "@/hooks/streamingMessageStore";
import { useStreamingMessage } from "@/hooks/useStreamingMessage";
import { H5Unavailable } from "@/components/h5/H5Unavailable";
import { IconButton } from "@/components/ui/IconButton";
import { ProviderGearIcon, ProviderIcon, resolveProviderIcon } from "@/components/ui/ProviderIcon";
import { useI18n } from "@/hooks/useI18n";
import { getLocalStorage } from "@/lib/client/local-storage";
import {
  readH5ModelPreference,
  writeH5ModelPreference,
} from "@/lib/client/h5-model-preference";
import type { H5ModelOption, ModelRef } from "@/lib/shared/h5-config";
import {
  createH5ChatHttpAdapter,
  createH5ChatStore,
  useH5ChatState,
} from "@/lib/client/h5-chat-store";
import { createSessionRuntimeState } from "@/lib/shared/session-runtime-state";
import {
  reduceSessionInput,
  type SessionEvent,
  type SessionEventEffect,
} from "@/lib/shared/session-events";
import { STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX, STREAMING_VIEWPORT_MAX_WINDOW_RATIO } from "@/lib/shared/streamingViewportHeight";
import type { AgentMessage, ToolResultMessage } from "@/lib/shared/types";
import { H5_SESSION_ENDED_EVENT } from "@/lib/shared/h5-session-frames";
import styles from "./H5ChatPage.module.css";

interface Props {
  slug: string;
  projectName: string;
}

type H5ModelsResponse = {
  modelList?: H5ModelOption[];
  current?: ModelRef | null;
};

const INSTANCE_STORAGE_PREFIX = "pi-work:h5";

function instanceStorageKey(slug: string): string {
  return `${INSTANCE_STORAGE_PREFIX}:${slug}:instance`;
}

function createInstanceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `inst-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readInstanceId(slug: string): string {
  const storage = getLocalStorage();
  const existing = storage?.getItem(instanceStorageKey(slug));
  if (existing) return existing;
  const created = createInstanceId();
  storage?.setItem(instanceStorageKey(slug), created);
  return created;
}

function rotateInstanceId(slug: string): string {
  const created = createInstanceId();
  getLocalStorage()?.setItem(instanceStorageKey(slug), created);
  return created;
}

function historyPath(slug: string, instanceId: string): string {
  return `/api/h5/${encodeURIComponent(slug)}/session?instance=${encodeURIComponent(instanceId)}`;
}

function eventsPath(slug: string, instanceId: string): string {
  return `/api/h5/${encodeURIComponent(slug)}/events?instance=${encodeURIComponent(instanceId)}`;
}

function modelsPath(slug: string): string {
  return `/api/h5/${encodeURIComponent(slug)}/models`;
}

function instancePath(slug: string): string {
  return `/api/h5/${encodeURIComponent(slug)}/instance`;
}

async function registerPresence(slug: string, instanceId: string): Promise<boolean> {
  try {
    const res = await fetch(instancePath(slug), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceId }),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return true;
  }
}

function releasePresence(slug: string, instanceId: string): void {
  try {
    void fetch(instancePath(slug), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceId, action: "release" }),
      keepalive: true,
    });
  } catch {
  }
}

function viewOnlyOrigin(message: AgentMessage): AgentMessage {
  if (message.role === "user" && message.origin?.kind === "h5") {
    return { ...message, origin: { kind: "web" } };
  }
  return message;
}

export function H5ChatPage({ slug, projectName }: Props) {
  const [instanceId, setInstanceId] = useState<string | null>(null);

  useEffect(() => {
    setInstanceId(readInstanceId(slug));
  }, [slug]);

  const startNewConversation = useCallback(() => {
    setInstanceId(rotateInstanceId(slug));
  }, [slug]);

  if (!instanceId) return <div className={styles.page} />;

  return (
    <H5Conversation
      key={instanceId}
      slug={slug}
      instanceId={instanceId}
      projectName={projectName}
      onStartNewConversation={startNewConversation}
    />
  );
}

function H5Conversation({
  slug,
  instanceId,
  projectName,
  onStartNewConversation,
}: Props & {
  instanceId: string;
  onStartNewConversation: () => void;
}) {
  const { t } = useI18n();
  const adapter = useMemo(() => createH5ChatHttpAdapter(slug), [slug]);
  const store = useMemo(() => createH5ChatStore(adapter, instanceId), [adapter, instanceId]);
  const chat = useH5ChatState(store);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [entryIds, setEntryIds] = useState<string[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [collapseNonce, setCollapseNonce] = useState(0);
  const [models, setModels] = useState<H5ModelOption[]>([]);
  const [model, setModel] = useState<ModelRef | null>(null);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [presence, setPresence] = useState<"checking" | "active" | "unavailable">("checking");
  const [streamToken, setStreamToken] = useState(0);
  const connectedRef = useRef(false);
  const appliedModelRef = useRef<string | null>(null);
  const preferredModelRef = useRef<ModelRef | null>(null);
  const runtimeRef = useRef(createSessionRuntimeState());
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastUserMsgRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);
  const pendingScrollToUserRef = useRef(false);
  const initialScrollDoneRef = useRef(false);
  const [streamingMaxHeight, setStreamingMaxHeight] = useState(STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX);
  const streamingState = useStreamingMessage(instanceId);

  useEffect(() => {
    const update = () =>
      setStreamingMaxHeight(
        Math.min(
          window.innerHeight * STREAMING_VIEWPORT_MAX_WINDOW_RATIO,
          STREAMING_VIEWPORT_ABSOLUTE_MAX_HEIGHT_PX,
        ),
      );
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(() => () => endStreaming(instanceId), [instanceId]);

  const scrollFollow = useScrollFollow({
    isActive: true,
    scrollContainerRef: scrollRef,
    messagesEndRef,
    lastUserMsgRef,
    pausedRef: userScrolledUpRef,
    messageCount: messages.length,
    pendingScrollToUserRef,
    initialScrollDoneRef,
  });

  const lastUserIndex = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === "user") return index;
    }
    return -1;
  }, [messages]);

  useEffect(() => {
    let cancelled = false;
    const release = () => releasePresence(slug, instanceId);
    window.addEventListener("pagehide", release);
    void registerPresence(slug, instanceId).then((accepted) => {
      if (!cancelled) setPresence(accepted ? "active" : "unavailable");
    });
    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", release);
      release();
    };
  }, [slug, instanceId]);
  useEffect(() => {
    if (presence !== "active") return;
    let cancelled = false;
    void fetch(modelsPath(slug), { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as H5ModelsResponse) : null))
      .then((data) => {
        if (cancelled || !data) return;
        const list = Array.isArray(data.modelList) ? data.modelList : [];
        setModels(list);
        const preferred = readH5ModelPreference(slug);
        const allowed =
          preferred && list.some((entry) => entry.provider === preferred.provider && entry.modelId === preferred.modelId)
            ? preferred
            : null;
        preferredModelRef.current = allowed;
        setModel(allowed ?? data.current ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [presence, slug]);

  const selectModel = useCallback(
    (provider: string, modelId: string) => {
      const next = { provider, modelId };
      preferredModelRef.current = next;
      setModel(next);
      writeH5ModelPreference(slug, next);
    },
    [slug],
  );

  useEffect(() => {
    const preferred = preferredModelRef.current;
    if (!sessionId || !preferred) return;
    const applied = `${sessionId}:${preferred.provider}:${preferred.modelId}`;
    if (appliedModelRef.current === applied) return;
    appliedModelRef.current = applied;
    void store.selectModel(preferred);
  }, [sessionId, model, store]);

  const loadHistory = useCallback(async () => {
    const res = await fetch(historyPath(slug, instanceId), { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      messages?: AgentMessage[];
      entryIds?: string[];
      sessionId?: string | null;
    };
    setMessages(Array.isArray(data.messages) ? data.messages : []);
    setEntryIds(Array.isArray(data.entryIds) ? data.entryIds : []);
    if (data.sessionId) setSessionId(data.sessionId);
  }, [slug, instanceId]);

  const loadStatus = useCallback(async () => {
    const status = await store.resume();
    if (status?.sessionId) setSessionId(status.sessionId);
  }, [store]);

  const applyEffect = useCallback(
    (effect: SessionEventEffect) => {
      if (effect.kind === "stream_message") {
        startStreaming(instanceId);
        scheduleStreamingUpdate(instanceId, effect.message);
        return;
      }
      if (effect.kind === "begin_stream") {
        startStreaming(instanceId);
        return;
      }
      if (effect.kind === "settle_stream") {
        if (effect.message) flushStreamingUpdateSync(instanceId, effect.message);
        endStreaming(instanceId, effect.keepForError);
        return;
      }
      if (effect.kind === "end_streaming_view") {
        const snapshot = getStreamingSnapshot(instanceId).streamingMessage;
        endStreaming(instanceId, snapshot?.role === "assistant" && snapshot.stopReason === "error");
        return;
      }
      if (effect.kind === "enqueue_permission_request") {
        store.requestPermission({
          toolCallId: effect.toolCallId,
          ruleName: effect.ruleName,
          command: effect.command,
        });
        return;
      }
      if (
        effect.kind === "reload_session_after_turn" ||
        effect.kind === "reload_session_after_compaction"
      ) {
        void loadHistory().catch(() => {});
        void loadStatus().catch(() => {});
      }
    },
    [instanceId, loadHistory, loadStatus, store],
  );

  const handleEvent = useCallback(
    (event: SessionEvent) => {
      if (event.type === "connected") return;
      if (event.type === "queue_update") {
        store.applyQueueUpdate(event.steering, event.followUp);
        return;
      }
      if (event.type === "agent_start") setCollapseNonce((value) => value + 1);
      const { state, effects } = reduceSessionInput(runtimeRef.current, event);
      runtimeRef.current = state;
      for (const effect of effects) applyEffect(effect);
    },
    [applyEffect, store],
  );

  useEffect(() => {
    if (presence !== "active") return;
    void loadHistory().catch(() => {});
    void loadStatus().catch(() => {});
  }, [presence, loadHistory, loadStatus]);

  useEffect(() => {
    if (presence !== "active" || !sessionId) return;
    const source = new EventSource(eventsPath(slug, instanceId));
    source.onopen = () => {
      connectedRef.current = true;
      void loadHistory().catch(() => {});
      void loadStatus().catch(() => {});
    };
    source.onmessage = (message) => {
      let frame: unknown;
      try {
        frame = JSON.parse(message.data);
      } catch {
        return;
      }
      if (
        typeof frame === "object" &&
        frame !== null &&
        (frame as { type?: unknown }).type === H5_SESSION_ENDED_EVENT
      ) {
        connectedRef.current = false;
        endStreaming(instanceId);
        store.markEnded();
        source.close();
        return;
      }
      handleEvent(frame as SessionEvent);
    };
    source.onerror = () => {
      connectedRef.current = false;
      source.close();
    };
    return () => {
      connectedRef.current = false;
      source.close();
    };
  }, [presence, slug, instanceId, sessionId, streamToken, handleEvent, loadHistory, loadStatus, store]);

  const streamingVisible = streamingState.isStreaming && streamingState.hasContent;

  const submit = useCallback(() => {
    const text = input.trim();
    if (!text || chat.sending || chat.ended) return;
    setInput("");
    setMessages((previous) => [
      ...previous,
      { role: "user", content: text, timestamp: Date.now(), origin: { kind: "web" } },
    ]);
    void store.send(text).then(() => {
      void loadStatus().catch(() => {});
      if (!connectedRef.current && !store.getState().ended) setStreamToken((value) => value + 1);
    });
  }, [input, chat.sending, chat.ended, store, loadStatus]);

  const abort = useCallback(() => {
    void store.abort().then(() => loadStatus().catch(() => {}));
  }, [store, loadStatus]);

  const toolResults = useMemo(() => {
    const map = new Map<string, ToolResultMessage>();
    for (const message of messages) {
      if (message.role === "toolResult") map.set(message.toolCallId, message);
    }
    return map;
  }, [messages]);

  const streaming_ = chat.phase === "streaming";

  if (presence === "unavailable") return <H5Unavailable />;
  if (presence === "checking") return <div className={styles.page} />;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.project}>{projectName}</span>
        <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
          {models.length > 0 && (
            <IconButton
              label={t("Switch model")}
              icon={
                <ProviderIcon
                  id={resolveProviderIcon(model?.provider, model?.modelId) ?? ""}
                  size={14}
                  fallback={<ProviderGearIcon size={14} />}
                />
              }
              onClick={() => setModelPickerOpen(true)}
            />
          )}
          <IconButton
            label={t("New conversation")}
            icon={<Plus size={14} />}
            onClick={onStartNewConversation}
          />
        </div>
      </header>
      <ModelPickerModal
        open={modelPickerOpen}
        model={model}
        modelList={models.map((entry) => ({
          id: entry.modelId,
          name: entry.name,
          provider: entry.provider,
        }))}
        onModelChange={selectModel}
        onClose={() => setModelPickerOpen(false)}
      />
      <div
        ref={scrollRef}
        className={styles.messages}
        onScroll={scrollFollow.handleScroll}
        onWheel={scrollFollow.handleWheel}
        onTouchMove={scrollFollow.handleTouchMove}
      >
        <div className={styles.inner}>
          <CollapseNonceProvider value={collapseNonce}>
            {messages.map((message, index) => {
              const view = (
                <MessageView
                  message={viewOnlyOrigin(message)}
                  entryId={entryIds[index]}
                  toolResults={toolResults}
                  modelNames={{}}
                  modelIcons={{}}
                  sessionId={sessionId}
                  showTimestamp
                />
              );
              return index === lastUserIndex ? (
                <div key={entryIds[index] ?? `message-${index}`} ref={lastUserMsgRef}>
                  {view}
                </div>
              ) : (
                <Fragment key={entryIds[index] ?? `message-${index}`}>{view}</Fragment>
              );
            })}
            {streamingVisible && (
              <StreamingMessageViewport
                tabId={instanceId}
                maxHeight={streamingMaxHeight}
                userScrollingUpRef={userScrolledUpRef}
                onResumeAutoScroll={scrollFollow.handleResume}
              >
                <StreamingBubble
                  tabId={instanceId}
                  toolResults={toolResults}
                  sessionId={sessionId}
                />
              </StreamingMessageViewport>
            )}
          </CollapseNonceProvider>
          {chat.queuedFollowUps > 0 && (
            <div className={styles.queued}>{t("{count} queued", { count: chat.queuedFollowUps })}</div>
          )}
          {chat.error && (
            <div className={styles.error}>
              {chat.errorCode === "queue_full"
                ? t("The reply queue is full. Wait for the current answer to finish.")
                : t("Send failed")}
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>
      {chat.pendingPermission && (
        <PermissionDialog
          request={{
            toolCallId: chat.pendingPermission.toolCallId,
            ruleName: chat.pendingPermission.ruleName,
            command: chat.pendingPermission.command,
            sessionId: instanceId,
          }}
          decisions={["allow_once", "deny"]}
          onDecide={(decision) => {
            if (decision !== "allow_similar") void store.resolvePermission(decision);
          }}
        />
      )}
      {chat.permissionTimedOut && !chat.pendingPermission && (
        <div className={styles.permissionNotice}>
          {t("Confirmation timed out. The command was not run. Try again.")}
        </div>
      )}
      {scrollFollow.showToBottom && !chat.ended && (
        <IconButton
          className={styles.toBottom}
          label={t("Scroll to bottom")}
          icon={<ChevronDown size={16} />}
          onClick={scrollFollow.handleToBottom}
        />
      )}
      {chat.ended ? (
        <div className={styles.ended}>
          <span className={styles.endedText}>{t("The session has ended")}</span>
          <button type="button" className={styles.endedButton} onClick={onStartNewConversation}>
            {t("Start a new conversation")}
          </button>
        </div>
      ) : (
        <div className={styles.composer}>
          <div className={styles.composerInner}>
            <textarea
              className={styles.input}
              value={input}
              placeholder={t("Send a task to the agent")}
              aria-label={t("Send a task to the agent")}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
            {streaming_ || chat.sending ? (
              <IconButton
                label={t("Stop")}
                className={styles.stop}
                icon={<Square size={16} />}
                onClick={abort}
              />
            ) : (
              <IconButton
                label={t("Send")}
                variant="primary"
                icon={<Send size={16} />}
                disabled={!input.trim()}
                onClick={submit}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
