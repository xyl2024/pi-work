"use client";

import { memo, useMemo, useSyncExternalStore } from "react";
import type { AgentMessage, ToolResultMessage } from "@/lib/shared/types";
import { EMPTY_STREAMING_SNAPSHOT, type SessionStreamingReader } from "@/lib/shared/streaming-snapshot";
import { MessageView } from "./MessageView";
import { tabStreamingReader } from "@/lib/client/tab-streaming-reader";

interface Props {
  tabId?: string;
  streaming?: SessionStreamingReader;
  modelNames?: Record<string, string>;
  modelIcons?: Record<string, string>;
  toolResults?: Map<string, ToolResultMessage>;
  cwd?: string | null;
  onOpenFile?: (filePath: string, fileName: string, line?: number) => void;
  sessionId?: string | null;
}

function StreamingBubbleInner({
  tabId,
  streaming,
  modelNames,
  modelIcons,
  toolResults,
  cwd,
  onOpenFile,
  sessionId,
}: Props) {
  const reader = useMemo(() => streaming ?? tabStreamingReader(tabId), [streaming, tabId]);
  const { isStreaming, streamingMessage } = useSyncExternalStore(
    reader.subscribe,
    reader.getSnapshot,
    () => EMPTY_STREAMING_SNAPSHOT,
  );
  if (!isStreaming || !streamingMessage) return null;
  return (
    <div className="streaming-message-item">
      <MessageView
        message={streamingMessage as AgentMessage}
        isStreaming
        toolResults={toolResults}
        modelNames={modelNames}
        modelIcons={modelIcons}
        cwd={cwd}
        onOpenFile={onOpenFile}
        sessionId={sessionId}
      />
    </div>
  );
}

export const StreamingBubble = memo(StreamingBubbleInner);
StreamingBubble.displayName = "StreamingBubble";
