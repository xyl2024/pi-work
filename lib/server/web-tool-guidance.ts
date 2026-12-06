import { PI_WORK_UI_TOOL_NAME, PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/pi-work-ui-tool-types";
import {
  WEB_FETCH_SYSTEM_PROMPT_BLOCK,
  WEB_FETCH_TOOL_NAME,
  WEB_SEARCH_SYSTEM_PROMPT_BLOCK,
  WEB_SEARCH_TOOL_NAME,
} from "@/lib/shared/web-tools";

export type SystemPromptAppendMode = "default" | "prefix" | "override";

export const PI_WORK_ROLE_PROMPT_BLOCK = `Role:
- Your name is Pi.
- The current product name is Pi Work.

Additional guidelines:
- Always consider using skill for task that matches the skill description.
- When showing files, use format like this: [filename](/path/to/file), rather than inline codeblock \`/path/to/file\`.
- When displaying images, use a format like this: ![image](/path/to/imagefile) so they render on the pi-work web interface.
- When writing code, write clean, self-explanatory code and avoid redundant comments.
- When writing documents, notes, or skills, keep them concise and avoid a lot of fluff.

Response style:
- Always response the user in authentic and colloquial Chinese.
- Always answer the user briefly, no nonsense, unless the user explicitly indicates they want a detailed explanation.
- When you need to show "changes", you could use a diff code block.`;

export function visualRepliesPromptBlock(
  enabled: boolean,
  sessionHasTool: (name: string) => boolean,
): string | null {
  if (!enabled) return null;
  return sessionHasTool(PI_WORK_UI_TOOL_NAME) ? PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK : null;
}

export function webToolGuidanceBlocks(sessionHasTool: (name: string) => boolean): string[] {
  const blocks: string[] = [];
  if (sessionHasTool(WEB_SEARCH_TOOL_NAME)) blocks.push(WEB_SEARCH_SYSTEM_PROMPT_BLOCK);
  if (sessionHasTool(WEB_FETCH_TOOL_NAME)) blocks.push(WEB_FETCH_SYSTEM_PROMPT_BLOCK);
  return blocks;
}

export function composeAppendSystemPrompt(input: {
  mode: SystemPromptAppendMode;
  baseAppend: string[];
  sandboxBlock?: string | null;
  sessionBlocks: string[];
  webBlocks: string[];
  memoryBlock?: string | null;
  uiBlock?: string | null;
}): string[] {
  const uiBlocks = input.uiBlock ? [input.uiBlock] : [];
  const memoryBlocks = input.memoryBlock ? [input.memoryBlock] : [];
  const sandboxBlocks = input.sandboxBlock ? [input.sandboxBlock] : [];
  if (input.mode === "override") {
    return [PI_WORK_ROLE_PROMPT_BLOCK, ...input.baseAppend, ...sandboxBlocks, ...uiBlocks];
  }
  if (input.mode === "prefix")
    return [
      PI_WORK_ROLE_PROMPT_BLOCK,
      ...input.baseAppend,
      ...sandboxBlocks,
      ...input.webBlocks,
      ...memoryBlocks,
      ...uiBlocks,
    ];
  return [
    PI_WORK_ROLE_PROMPT_BLOCK,
    ...input.baseAppend,
    ...sandboxBlocks,
    ...input.sessionBlocks,
    ...input.webBlocks,
    ...memoryBlocks,
    ...uiBlocks,
  ];
}

export function composeOverrideSystemPrompt(
  overrideText: string,
  webBlocks: string[],
  memoryBlock?: string | null,
  uiBlock?: string | null,
  sandboxBlock?: string | null,
): string {
  const blocks = [
    ...(sandboxBlock ? [sandboxBlock] : []),
    ...webBlocks,
    ...(memoryBlock ? [memoryBlock] : []),
    ...(uiBlock ? [uiBlock] : []),
  ];
  if (blocks.length === 0) return `${PI_WORK_ROLE_PROMPT_BLOCK}\n\n${overrideText}`;
  return `${PI_WORK_ROLE_PROMPT_BLOCK}\n\n${overrideText}\n\n${blocks.join("\n\n")}`;
}
