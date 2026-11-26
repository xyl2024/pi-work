"use client";

import { memo, useMemo } from "react";
import type { AgentMessage, ToolResultMessage, ReadFileInfo } from "@/lib/shared/types";
import type { ToolDiffStats } from "@/lib/shared/tool-diff-stats";
import { UserMessageView } from "./message-view/UserMessageView";
import { AssistantMessageView } from "./message-view/AssistantMessageView";
import { CollapseNonceProvider, FileLinkProvider } from "./message-view/context";
import type { TurnCallSummary } from "@/lib/shared/turn-call-metrics";

interface Props {
  message: AgentMessage;
  isStreaming?: boolean;
  toolResults?: Map<string, ToolResultMessage>;
  modelNames?: Record<string, string>;
  modelIcons?: Record<string, string>;
  entryId?: string;
  onNavigate?: (entryId: string) => void;
  branchAnchorEntryId?: string;
  onEditContent?: (content: string) => void;
  showTimestamp?: boolean;
  keywords?: string[];
  highlightEntryId?: string | null;
  isSearchMatch?: boolean;
  afterContent?: React.ReactNode;
  readFiles?: ReadFileInfo[];
  turnDiffStats?: ToolDiffStats | null;
  onOpenFile?: (filePath: string, fileName: string) => void;
  cwd?: string | null;
  sessionId?: string | null;
  readAloud?: boolean;
  variant?: "answer" | "process";
  turnSummary?: TurnCallSummary | null;
}

function MessageViewInner({ message, isStreaming, toolResults, modelNames, modelIcons, entryId, onNavigate, branchAnchorEntryId, onEditContent, showTimestamp, keywords, highlightEntryId, isSearchMatch, afterContent, readFiles, turnDiffStats, onOpenFile, cwd, sessionId, readAloud, variant, turnSummary }: Props) {
  const isFocused = !!(highlightEntryId && entryId === highlightEntryId);
  const fileLinkHandler = useMemo(
    () => (onOpenFile ? { openFile: onOpenFile, cwd } : null),
    [onOpenFile, cwd],
  );

  if (message.role === "user") {
    return (
      <div className={isFocused ? "search-flash" : undefined}>
        <UserMessageView message={message} isFocused={isFocused} onNavigate={onNavigate} branchAnchorEntryId={branchAnchorEntryId} onEditContent={onEditContent} keywords={keywords} isSearchMatch={isSearchMatch} />
      </div>
    );
  }
  if (message.role === "assistant") {
    return (
      <div className={isFocused ? "search-flash" : undefined}>
        <FileLinkProvider value={fileLinkHandler}>
          <AssistantMessageView message={message} isStreaming={isStreaming} toolResults={toolResults} modelNames={modelNames} modelIcons={modelIcons} showTimestamp={showTimestamp} keywords={keywords} isSearchMatch={isSearchMatch} afterContent={afterContent} readFiles={readFiles} turnDiffStats={turnDiffStats} onOpenFile={onOpenFile} cwd={cwd} sessionId={sessionId} readAloud={readAloud} variant={variant} turnSummary={turnSummary} />
        </FileLinkProvider>
      </div>
    );
  }
  if (message.role === "toolResult") {
    return null;
  }
  return null;
}

export const MessageView = memo(MessageViewInner);
MessageView.displayName = "MessageView";

export { CollapseNonceProvider };
