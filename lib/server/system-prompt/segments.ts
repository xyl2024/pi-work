import type { ResolvedSandboxPolicy } from "../sandbox/policy";
import { composeAppendSandboxSegment } from "../sandbox/prompt-segment";
import { PI_WORK_ROLE_PROMPT_BLOCK, visualRepliesPromptBlock, webToolGuidanceBlocks } from "../web-tool-guidance";
import { ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK } from "../ask-user-questions-tool";
import { buildSubagentSystemPromptBlock } from "../subagent-tool";
import { ASK_USER_QUESTIONS_TOOL_NAME } from "../../shared/ask-user-questions-tool-types";
import { LEGACY_SPAWN_SUBAGENT_TOOL_NAME, SUBAGENT_TOOL_NAME } from "../../shared/subagent";
import type { SystemPromptSegmentId } from "../../shared/system-prompt-segments";

export type SystemPromptChannel = "default" | "prefix" | "override";

export type SystemPromptSessionContext = {
  channel: SystemPromptChannel;
  sandboxPolicy: ResolvedSandboxPolicy;
  sessionHasTool: (name: string) => boolean;
  webGuidance: boolean;
  memoryBlock: string | null;
  visualReplies: boolean;
  overrideText: string | null;
};

export type SystemPromptSegmentContext = SystemPromptSessionContext & {
  baseAppend: string[];
  force: boolean;
};

export type SystemPromptSegment = {
  id: SystemPromptSegmentId;
  render(context: SystemPromptSegmentContext): string | null;
};

export type RenderedSystemPromptSegment = {
  id: SystemPromptSegmentId;
  text: string;
};

function joinBlocks(blocks: readonly (string | null)[]): string | null {
  const present = blocks.filter((block): block is string => Boolean(block));
  return present.length > 0 ? present.join("\n\n") : null;
}

export const SYSTEM_PROMPT_SEGMENTS: readonly SystemPromptSegment[] = [
  {
    id: "role",
    render: () => PI_WORK_ROLE_PROMPT_BLOCK,
  },
  {
    id: "override",
    render: (context) => (context.force ? context.overrideText : null),
  },
  {
    id: "append-system",
    render: (context) => (context.force ? null : joinBlocks(context.baseAppend)),
  },
  {
    id: "sandbox",
    render: (context) => composeAppendSandboxSegment(context.sandboxPolicy),
  },
  {
    id: "session-tools",
    render: (context) => {
      if (context.force || context.channel !== "default") return null;
      return joinBlocks([
        context.sessionHasTool(ASK_USER_QUESTIONS_TOOL_NAME) ? ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK : null,
        context.sessionHasTool(SUBAGENT_TOOL_NAME) || context.sessionHasTool(LEGACY_SPAWN_SUBAGENT_TOOL_NAME)
          ? buildSubagentSystemPromptBlock()
          : null,
      ]);
    },
  },
  {
    id: "web-guidance",
    render: (context) => {
      if (!context.webGuidance) return null;
      if (!context.force && context.channel === "override") return null;
      return joinBlocks(webToolGuidanceBlocks(context.sessionHasTool));
    },
  },
  {
    id: "memory",
    render: (context) => {
      if (!context.force && context.channel === "override") return null;
      return context.memoryBlock;
    },
  },
  {
    id: "visual-replies",
    render: (context) => visualRepliesPromptBlock(context.visualReplies, context.sessionHasTool),
  },
];

export function assembleSystemPromptSegments(context: SystemPromptSegmentContext): RenderedSystemPromptSegment[] {
  return SYSTEM_PROMPT_SEGMENTS.flatMap((segment) => {
    const text = segment.render(context);
    return text ? [{ id: segment.id, text }] : [];
  });
}

export function joinSystemPromptSegments(segments: readonly RenderedSystemPromptSegment[]): string {
  return segments.map((segment) => segment.text).join("\n\n");
}

export function renderAppendSystemPrompt(session: SystemPromptSessionContext, baseAppend: string[]): string[] {
  return assembleSystemPromptSegments({ ...session, baseAppend, force: false }).map((segment) => segment.text);
}

export function renderOverrideSystemPrompt(session: SystemPromptSessionContext): string {
  return joinSystemPromptSegments(assembleSystemPromptSegments({ ...session, baseAppend: [], force: true }));
}
