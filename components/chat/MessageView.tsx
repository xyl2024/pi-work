"use client";

import { memo, useMemo } from "react";
import type { AgentMessage, ToolResultMessage } from "@/lib/shared/types";
import { UserMessageView } from "./message-view/UserMessageView";
import { AssistantMessageView } from "./message-view/AssistantMessageView";
import { PiWorkUiCards } from "./message-view/blocks";
import {
  CollapseNonceProvider,
  FileLinkProvider,
  PiWorkUiReplyProvider,
  type PiWorkUiReplyHandler,
} from "./message-view/context";
import { useFileAccess } from "@/components/files/FileAccessProvider";
import { requestExplorerReveal } from "@/lib/client/explorer-reveal";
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
  onOpenFile?: (filePath: string, fileName: string, line?: number) => void;
  cwd?: string | null;
  sessionId?: string | null;
  readAloud?: boolean;
  variant?: "answer" | "process";
  spacing?: number;
  turnSummary?: TurnCallSummary | null;
  hideCards?: boolean;
  cardsOnly?: boolean;
  onSendPrompt?: PiWorkUiReplyHandler;
}

function MessageViewInner({
  message,
  isStreaming,
  toolResults,
  modelNames,
  modelIcons,
  entryId,
  onNavigate,
  branchAnchorEntryId,
  onEditContent,
  showTimestamp,
  keywords,
  highlightEntryId,
  isSearchMatch,
  afterContent,
  onOpenFile,
  cwd,
  sessionId,
  readAloud,
  variant,
  spacing,
  turnSummary,
  hideCards,
  cardsOnly,
  onSendPrompt,
}: Props) {
  const isFocused = !!(highlightEntryId && entryId === highlightEntryId);
  const access = useFileAccess();
  const fileLinkHandler = useMemo(
    () =>
      onOpenFile
        ? {
            openFile: onOpenFile,
            cwd,
            isDirectory: async (path: string) => (await access.statPath(path))?.isDir ?? false,
            revealInExplorer: requestExplorerReveal,
          }
        : null,
    [onOpenFile, cwd, access],
  );

  if (message.role === "user") {
    return (
      <div className={isFocused ? "search-flash" : undefined}>
        <UserMessageView
          message={message}
          isFocused={isFocused}
          onNavigate={onNavigate}
          branchAnchorEntryId={branchAnchorEntryId}
          onEditContent={onEditContent}
          keywords={keywords}
          isSearchMatch={isSearchMatch}
        />
      </div>
    );
  }
  if (message.role === "assistant") {
    return (
      <div className={isFocused ? "search-flash" : undefined}>
        <FileLinkProvider value={fileLinkHandler}>
          <PiWorkUiReplyProvider value={onSendPrompt ?? null}>
            {cardsOnly ? (
              <PiWorkUiCards content={message.content ?? []} toolResults={toolResults} cwd={cwd} />
            ) : (
              <AssistantMessageView
                message={message}
                isStreaming={isStreaming}
                toolResults={toolResults}
                modelNames={modelNames}
                modelIcons={modelIcons}
                showTimestamp={showTimestamp}
                keywords={keywords}
                isSearchMatch={isSearchMatch}
                afterContent={afterContent}
                cwd={cwd}
                sessionId={sessionId}
                readAloud={readAloud}
                variant={variant}
                spacing={spacing}
                turnSummary={turnSummary}
                hideCards={hideCards}
              />
            )}
          </PiWorkUiReplyProvider>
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
