import type { PromptLanguage } from "../system-prompt-i18n";
import type { ResolvedSandboxPolicy } from "../sandbox/policy";
import {
  renderSystemPrompt,
  type SystemPromptChannel,
  type SystemPromptContextFile,
  type SystemPromptInjection,
  type SystemPromptRenderedSegment,
  type SystemPromptRenderResult,
  type SystemPromptSkill,
  type SystemPromptSubagentProfile,
} from "./renderer";

export interface SystemPromptChannelOptions {
  channel: SystemPromptChannel;
  prefix?: string | null;
  overrideText?: string | null;
  stripDefaultSections?: boolean;
}

export interface SystemPromptRequestSnapshot {
  cwd: string;
  toolNames: readonly string[];
  hiddenToolNames?: readonly string[];
  skills?: readonly SystemPromptSkill[];
  contextFiles?: readonly SystemPromptContextFile[];
  sandboxPolicy: ResolvedSandboxPolicy;
  memoryBlock?: string | null;
  visualReplies: boolean;
  language?: PromptLanguage;
  piDocsEnabled?: boolean;
  appendBase?: readonly string[];
  subagentProfiles?: readonly SystemPromptSubagentProfile[];
  promptGuidelines?: readonly string[];
  injections?: readonly SystemPromptInjection[];
  hidePromptWhenNoTools?: boolean;
}

export interface SystemPromptRequestResult extends SystemPromptRenderResult {
  segments: SystemPromptRenderedSegment[];
}

export function renderRequestSystemPrompt(
  options: SystemPromptChannelOptions,
  snapshot: SystemPromptRequestSnapshot,
): SystemPromptRequestResult {
  if (snapshot.hidePromptWhenNoTools && snapshot.toolNames.length === 0) {
    return { segments: [], text: "" };
  }
  return renderSystemPrompt({
    channel: options.channel,
    cwd: snapshot.cwd,
    tools: snapshot.toolNames,
    hiddenTools: snapshot.hiddenToolNames,
    skills: snapshot.skills,
    contextFiles: snapshot.contextFiles,
    sandboxPolicy: snapshot.sandboxPolicy,
    memoryBlock: snapshot.memoryBlock,
    visualReplies: snapshot.visualReplies,
    language: snapshot.language,
    prefix: options.prefix ?? null,
    overrideText: options.overrideText ?? null,
    stripDefaultSections: options.stripDefaultSections,
    piDocsEnabled: snapshot.piDocsEnabled,
    appendBase: snapshot.appendBase,
    subagentProfiles: snapshot.subagentProfiles,
    promptGuidelines: snapshot.promptGuidelines,
    injections: snapshot.injections,
  });
}
