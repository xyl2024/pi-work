import type { SessionEvent } from "./session-events";

export type WorktreeMutation = "none" | "refresh" | "force";

const WORKTREE_MUTATING_TOOL_NAMES = new Set(["edit", "write"]);

function commandTouchesGit(args: unknown): boolean {
  if (!args || typeof args !== "object") return false;
  const command = (args as { command?: unknown }).command;
  if (typeof command !== "string" || command.length === 0) return false;
  return /\bgit\b/.test(command);
}

export function worktreeMutationOf(toolName: string | undefined, args: unknown): WorktreeMutation {
  if (!toolName) return "none";
  if (WORKTREE_MUTATING_TOOL_NAMES.has(toolName)) return "refresh";
  if (toolName === "bash" && commandTouchesGit(args)) return "force";
  return "none";
}

export interface WorktreeMutationWatch {
  observe(event: SessionEvent): WorktreeMutation;
}

export function createWorktreeMutationWatch(): WorktreeMutationWatch {
  const argsByCallId = new Map<string, unknown>();
  return {
    observe(event) {
      if (event.type === "tool_execution_start") {
        argsByCallId.set(event.toolCallId, event.args);
        return "none";
      }
      if (event.type !== "tool_execution_end") return "none";
      if (!argsByCallId.has(event.toolCallId)) return "none";
      const args = argsByCallId.get(event.toolCallId);
      argsByCallId.delete(event.toolCallId);
      return worktreeMutationOf(event.toolName, args);
    },
  };
}
