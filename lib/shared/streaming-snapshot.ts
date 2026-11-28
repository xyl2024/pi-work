import type { AgentMessage, ToolCallContent } from "./types";

export interface SessionStreamingSnapshot {
  isStreaming: boolean;
  isThinking: boolean;
  hasContent: boolean;
  streamingMessage: Partial<AgentMessage> | null;
}

export const EMPTY_STREAMING_SNAPSHOT: SessionStreamingSnapshot = {
  isStreaming: false,
  isThinking: false,
  hasContent: false,
  streamingMessage: null,
};

export interface SessionStreamingReader {
  subscribe(listener: () => void): () => void;
  getSnapshot(): SessionStreamingSnapshot;
}

function lastBlock(message: Partial<AgentMessage> | null) {
  if (!message || message.role !== "assistant" || !Array.isArray(message.content)) return null;
  return message.content[message.content.length - 1] ?? null;
}

export function isStreamingThinkingMessage(message: Partial<AgentMessage> | null): boolean {
  const block = lastBlock(message);
  return block?.type === "thinking" && typeof block.thinking === "string";
}

export function isStreamingBodyMessage(message: Partial<AgentMessage> | null): boolean {
  const block = lastBlock(message);
  return block?.type === "text" && typeof block.text === "string";
}

export function streamingToolCallBlock(message: Partial<AgentMessage> | null): ToolCallContent | null {
  const block = lastBlock(message);
  return block?.type === "toolCall" ? block : null;
}

export function isStreamingToolCallMessage(message: Partial<AgentMessage> | null): boolean {
  return streamingToolCallBlock(message) !== null;
}

export function isStreamingErrorMessage(message: Partial<AgentMessage> | null): boolean {
  return message?.role === "assistant" && message.stopReason === "error";
}
