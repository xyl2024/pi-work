import { getCurrentTools, type Tool, type ToolReference } from "@earendil-works/pi-ai";

type ProjectableSystemMessage = {
  role: "system";
  content?: unknown;
  sections?: Record<string, string | null>;
  toolsAdded?: Tool[];
  toolsRemoved?: ToolReference[];
  timestamp?: number;
  [key: string]: unknown;
};

export function declaredPromptToolNames<M extends { role: string }>(messages: readonly M[]): string[] {
  return getCurrentTools(messages).map((tool) => tool.name);
}

export function projectSystemPromptMessages<M extends { role: string }>(
  messages: readonly M[],
  systemPrompt: string,
): M[] {
  const head = messages[0]?.role === "system" ? (messages[0] as M & ProjectableSystemMessage) : undefined;
  const tools = getCurrentTools(messages);
  if (!head && messages.length === 0 && tools.length === 0 && systemPrompt.length === 0) return [];

  const remainder = head
    ? Object.fromEntries(
        Object.entries(head).filter(([key]) => !["content", "sections", "toolsAdded", "toolsRemoved"].includes(key)),
      )
    : {};
  const nextHead = {
    ...remainder,
    role: "system",
    content: systemPrompt,
    ...(tools.length > 0 || (head !== undefined && "toolsAdded" in head) ? { toolsAdded: tools } : {}),
    ...(head?.toolsRemoved !== undefined ? { toolsRemoved: head.toolsRemoved } : {}),
    timestamp: head?.timestamp ?? 0,
  };
  const tail = messages.slice(head ? 1 : 0).filter((message) => message.role !== "system");
  return [nextHead as unknown as M, ...tail];
}

export class SystemPromptRequestProjection<M extends { role: string }, R extends { text: string }> {
  private lastInput: string | null = null;
  private lastProjection: { messages: M[]; rendered: R } | null = null;
  private lastPrompt: string | null = null;

  project(messages: readonly M[], render: () => R): { messages: M[]; rendered: R; fresh: boolean } {
    const input = JSON.stringify(messages);
    if (this.lastInput === input && this.lastProjection) {
      return { ...this.lastProjection, fresh: false };
    }
    const rendered = render();
    const projected = projectSystemPromptMessages(messages, rendered.text);
    this.lastInput = input;
    this.lastProjection = { messages: projected, rendered };
    this.lastPrompt = rendered.text;
    return { messages: projected, rendered, fresh: true };
  }

  lastProjectedPrompt(): string | null {
    return this.lastPrompt;
  }
}
