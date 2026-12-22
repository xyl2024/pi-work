"use client";

import { createContext, useContext, type ReactNode } from "react";
import { ExpansionMemoryProvider } from "./expansion-state";
import { aggregateCallMetrics } from "@/lib/shared/model-call-metrics";
import type { FileLinkOpeners } from "@/lib/client/file-link-open";
import type { MessageCallMetrics } from "@/lib/shared/token-audit-types";

const CollapseNonceContext = createContext(0);

export function CollapseNonceProvider({
  value,
  resetKey,
  children,
}: {
  value: number;
  resetKey: string;
  children: ReactNode;
}) {
  return (
    <CollapseNonceContext.Provider value={value}>
      <ExpansionMemoryProvider resetKey={resetKey}>{children}</ExpansionMemoryProvider>
    </CollapseNonceContext.Provider>
  );
}

export function useCollapseNonce(): number {
  return useContext(CollapseNonceContext);
}

export interface FileLinkHandler extends FileLinkOpeners {
  cwd?: string | null;
}

const FileLinkContext = createContext<FileLinkHandler | null>(null);

export const FileLinkProvider = FileLinkContext.Provider;

export function useFileLinkHandler(): FileLinkHandler | null {
  return useContext(FileLinkContext);
}

export interface PiWorkUiReplyHandler {
  send: (text: string) => void;
  fill: (text: string) => void;
}

const PiWorkUiReplyContext = createContext<PiWorkUiReplyHandler | null>(null);

export const PiWorkUiReplyProvider = PiWorkUiReplyContext.Provider;

export function usePiWorkUiReply(): PiWorkUiReplyHandler | null {
  return useContext(PiWorkUiReplyContext);
}

export interface MarkdownRuntime {
  isStreaming?: boolean;
  onImageClick?: (src: string) => void;
  baseDir?: string | null;
}

const EMPTY_MARKDOWN_RUNTIME: MarkdownRuntime = {};

const MarkdownRuntimeContext = createContext<MarkdownRuntime>(EMPTY_MARKDOWN_RUNTIME);

export const MarkdownRuntimeProvider = MarkdownRuntimeContext.Provider;

export function useMarkdownRuntime(): MarkdownRuntime {
  return useContext(MarkdownRuntimeContext);
}

const MessageCallMetricsContext = createContext<ReadonlyMap<string, readonly MessageCallMetrics[]> | null>(null);

export const MessageCallMetricsProvider = MessageCallMetricsContext.Provider;

const NO_CALLS: readonly MessageCallMetrics[] = [];

export function useMessageCallMetrics(messageId?: string | number | null): readonly MessageCallMetrics[] {
  const metrics = useContext(MessageCallMetricsContext);
  if (!metrics || messageId === undefined || messageId === null) return NO_CALLS;
  return metrics.get(String(messageId)) ?? NO_CALLS;
}

export function useMessageCallMetricsAggregate(messageId?: string | number | null) {
  return aggregateCallMetrics(useMessageCallMetrics(messageId));
}
