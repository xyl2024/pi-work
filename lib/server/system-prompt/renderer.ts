import {
  ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK,
  ASK_USER_QUESTIONS_TOOL_NAME,
} from "../../shared/ask-user-questions-tool-types";
import { LEGACY_SPAWN_SUBAGENT_TOOL_NAME, SUBAGENT_TOOL_NAME } from "../../shared/subagent";
import {
  stripDefaultSystemPromptSections,
  SYSTEM_PROMPT_SEGMENT_LABEL_KEYS,
} from "../../shared/system-prompt-segments";
import type { SystemPromptSegmentId } from "../../shared/system-prompt-segments";
import { promptInjectionSectionName, type PromptInjectionDisplay } from "../../shared/system-prompt-injections";
import type { ResolvedSandboxPolicy } from "../sandbox/policy";
import { composeAppendSandboxSegment } from "../sandbox/prompt-segment";
import { translateSystemPrompt, type PromptLanguage } from "../system-prompt-i18n";
import { buildSubagentSystemPromptBlock } from "../subagent-tool";
import { PI_WORK_ROLE_PROMPT_BLOCK, visualRepliesPromptBlock } from "../web-tool-guidance";
import {
  formatSkillsSection,
  normalizeCwd,
  PI_PREAMBLE,
  renderDocsSection,
  renderProjectContextSection,
  renderRulesSection,
  renderToolsSection,
  wrapPromptSection,
} from "./transcript";

export type SystemPromptChannel = "default" | "prefix" | "override";

export interface SystemPromptSkill {
  name: string;
  description: string;
  filePath: string;
  disableModelInvocation?: boolean;
}

export interface SystemPromptContextFile {
  path: string;
  content: string;
}

export type SystemPromptInjection = PromptInjectionDisplay;

export interface SystemPromptSubagentProfile {
  name: string;
  description: string;
}

export interface SystemPromptRenderInput {
  channel: SystemPromptChannel;
  cwd: string;
  tools: readonly string[];
  hiddenTools?: readonly string[];
  skills?: readonly SystemPromptSkill[];
  contextFiles?: readonly SystemPromptContextFile[];
  sandboxPolicy: ResolvedSandboxPolicy;
  memoryBlock?: string | null;
  visualReplies: boolean;
  language?: PromptLanguage;
  prefix?: string | null;
  overrideText?: string | null;
  stripDefaultSections?: boolean;
  piDocsEnabled?: boolean;
  appendBase?: readonly string[];
  subagentProfiles?: readonly SystemPromptSubagentProfile[];
  promptGuidelines?: readonly string[];
  injections?: readonly SystemPromptInjection[];
}

export interface SystemPromptRenderedSegment {
  id: string;
  labelKey?: string;
  label?: string;
  mono: boolean;
  text: string;
  translate?: boolean;
  injection?: boolean;
}

export interface SystemPromptRenderResult {
  segments: SystemPromptRenderedSegment[];
  text: string;
}

interface RawSegment {
  id: string;
  labelKey?: string;
  label?: string;
  mono: boolean;
  text: string;
  injection?: boolean;
}

function segmentRef(id: string, label?: string): Pick<RawSegment, "id" | "labelKey" | "label" | "mono"> {
  if (id.startsWith("agents:")) return { id, labelKey: id.slice("agents:".length), mono: true };
  if (label !== undefined) return { id, label, mono: false };
  return {
    id,
    labelKey: SYSTEM_PROMPT_SEGMENT_LABEL_KEYS[id as SystemPromptSegmentId] ?? id,
    mono: false,
  };
}

function rawSegment(id: string, text: string, label?: string): RawSegment {
  return { ...segmentRef(id, label), text };
}

function joinBlocks(blocks: readonly (string | null)[]): string | null {
  const present = blocks.filter((block): block is string => Boolean(block));
  return present.length > 0 ? present.join("\n\n") : null;
}

function hasTool(tools: readonly string[], name: string): boolean {
  return tools.includes(name);
}

function renderSessionTools(
  tools: readonly string[],
  profiles?: readonly SystemPromptSubagentProfile[],
): string | null {
  return joinBlocks([
    hasTool(tools, ASK_USER_QUESTIONS_TOOL_NAME) ? ASK_USER_QUESTIONS_SYSTEM_PROMPT_BLOCK : null,
    hasTool(tools, SUBAGENT_TOOL_NAME) || hasTool(tools, LEGACY_SPAWN_SUBAGENT_TOOL_NAME)
      ? buildSubagentSystemPromptBlock(profiles)
      : null,
  ]);
}

function addendumSegments(input: SystemPromptRenderInput, declaredTools: readonly string[]): RawSegment[] {
  const force = input.channel === "override";
  const blocks: RawSegment[] = [rawSegment("role", PI_WORK_ROLE_PROMPT_BLOCK)];
  if (force) {
    if (input.overrideText) blocks.push(rawSegment("override", input.overrideText));
  } else if (input.channel === "default") {
    const appendText = joinBlocks(input.appendBase ?? []);
    if (appendText) blocks.push(rawSegment("append-system", appendText));
  }
  blocks.push(rawSegment("sandbox", composeAppendSandboxSegment(input.sandboxPolicy)));
  if (!force && input.channel === "default") {
    const sessionTools = renderSessionTools(declaredTools, input.subagentProfiles);
    if (sessionTools) blocks.push(rawSegment("session-tools", sessionTools));
  }
  if (input.memoryBlock) blocks.push(rawSegment("memory", input.memoryBlock));
  const visual = visualRepliesPromptBlock(input.visualReplies, (name) => hasTool(declaredTools, name));
  if (visual) blocks.push(rawSegment("visual-replies", visual));
  return blocks;
}

export function renderSystemPrompt(input: SystemPromptRenderInput): SystemPromptRenderResult {
  const language = input.language ?? "en";
  const declaredTools = input.tools.filter((name) => !(input.hiddenTools ?? []).includes(name));
  const segments: RawSegment[] = [];
  const injectionSegments: RawSegment[] = (input.injections ?? []).map((injection) => ({
    ...rawSegment(injection.id, injection.text, injection.label),
    injection: true,
  }));

  if (input.channel === "override") {
    const blocks = addendumSegments(input, declaredTools);
    segments.push(...blocks);
    const rawPrompt = blocks.map((block) => block.text).join("\n\n");
    return finishPrompt(rawPrompt, segments, injectionSegments, language);
  }

  const rawParts: string[] = [];
  if (input.channel === "prefix" && input.prefix) {
    segments.push(rawSegment("prefix", input.prefix));
  }
  const preamble = PI_PREAMBLE;
  rawParts.push(preamble);
  segments.push(rawSegment("base", preamble));

  const toolsBody = renderToolsSection(declaredTools);
  rawParts.push(wrapPromptSection("tools", toolsBody));
  segments.push(rawSegment("available-tools", toolsBody));

  const rulesBody = renderRulesSection(declaredTools, input.promptGuidelines);
  rawParts.push(wrapPromptSection("rules", rulesBody));
  segments.push(rawSegment("guidelines", rulesBody));

  const showDocs = input.channel === "prefix" || input.piDocsEnabled !== false;
  if (showDocs) {
    const docsBody = renderDocsSection();
    rawParts.push(wrapPromptSection("docs", docsBody));
    segments.push(rawSegment("pi-docs", docsBody));
  }

  const blocks = addendumSegments(input, declaredTools);
  segments.push(...blocks);
  const addendumBody = blocks.map((block) => block.text).join("\n\n");
  if (addendumBody) rawParts.push(wrapPromptSection("addendum", addendumBody));

  const contextFiles = input.contextFiles ?? [];
  if (contextFiles.length > 0) {
    rawParts.push(wrapPromptSection("project_context", renderProjectContextSection(contextFiles)));
    for (const file of contextFiles) {
      segments.push(rawSegment(`agents:${file.path}`, file.content));
    }
  }

  if (input.channel === "default") {
    const skillsBody = formatSkillsSection(input.skills ?? [], declaredTools, input.tools);
    if (skillsBody) {
      rawParts.push(wrapPromptSection("skills", skillsBody));
      segments.push(rawSegment("skills", skillsBody));
    }
  }

  const cwdBody = normalizeCwd(input.cwd);
  rawParts.push(wrapPromptSection("cwd", cwdBody));
  segments.push(rawSegment("cwd", cwdBody));

  let rawPrompt = rawParts.join("\n\n");
  if (input.channel === "prefix") {
    if (input.stripDefaultSections) rawPrompt = stripDefaultSystemPromptSections(rawPrompt);
    if (input.prefix) rawPrompt = `${input.prefix}\n\n${rawPrompt}`;
  }
  return finishPrompt(rawPrompt, segments, injectionSegments, language);
}

function finishPrompt(
  rawPrompt: string,
  segments: readonly RawSegment[],
  injectionSegments: readonly RawSegment[],
  language: PromptLanguage,
): SystemPromptRenderResult {
  const translatedPrompt = translateSystemPrompt(rawPrompt, language);
  const renderedSegments: SystemPromptRenderedSegment[] = segments.map((segment) => ({
    id: segment.id,
    ...(segment.labelKey !== undefined ? { labelKey: segment.labelKey } : {}),
    ...(segment.label !== undefined ? { label: segment.label } : {}),
    mono: segment.mono,
    text: translateSystemPrompt(segment.text, language),
  }));
  const injectionParts = injectionSegments.map((segment) =>
    wrapPromptSection(promptInjectionSectionName(segment.id), segment.text),
  );
  for (const segment of injectionSegments) {
    renderedSegments.push({
      id: segment.id,
      ...(segment.labelKey !== undefined ? { labelKey: segment.labelKey } : {}),
      ...(segment.label !== undefined ? { label: segment.label } : {}),
      mono: segment.mono,
      text: segment.text,
      translate: false,
      injection: true,
    });
  }
  const parts = [translatedPrompt, ...injectionParts].filter((part) => part.length > 0);
  return { segments: renderedSegments, text: parts.join("\n\n") };
}
