import { stripDefaultSystemPromptSections, stripPiDocumentationSection } from "../../shared/system-prompt-segments";
import type { SystemPromptChangeEntryData } from "../../shared/system-prompt-change";
import { translateSystemPrompt } from "../system-prompt-i18n";
import { createLogger } from "../logger";
import { detectSystemPromptChange } from "./change-detection";
import type { RenderedSystemPromptSegment, SystemPromptChannel } from "./segments";

const log = createLogger("system-prompt-pipeline");

export type SystemPromptPipelineStepId =
  "strip-preset-docs" | "rewrite-prefix-override" | "translate" | "detect-changes";

export type SystemPromptChangeDetection = {
  sessionId: string;
  structuredSegments: readonly RenderedSystemPromptSegment[];
  hasExistingEntry: () => boolean;
  appendEntry: (data: SystemPromptChangeEntryData) => void;
};

export type SystemPromptPipelineInput = {
  systemPrompt: string;
  channel: SystemPromptChannel;
  prefix: string | null;
  override: (() => string) | null;
  stripDefaultSections: boolean;
  piDocsManaged: boolean;
  piDocsEnabled: () => boolean;
  language: "en" | "zh";
  changeDetection?: SystemPromptChangeDetection;
};

export type SystemPromptPipelineStep = {
  id: SystemPromptPipelineStepId;
  run(input: SystemPromptPipelineInput): string;
};

function stripPresetDocs(input: SystemPromptPipelineInput): string {
  if (input.piDocsManaged) {
    return input.piDocsEnabled() ? input.systemPrompt : stripPiDocumentationSection(input.systemPrompt);
  }
  if (input.prefix && input.stripDefaultSections) return stripDefaultSystemPromptSections(input.systemPrompt);
  return input.systemPrompt;
}

function rewritePrefixOverride(input: SystemPromptPipelineInput): string {
  if (input.override) return input.override();
  if (input.prefix) return `${input.prefix}\n\n${input.systemPrompt}`;
  return input.systemPrompt;
}

function translate(input: SystemPromptPipelineInput): string {
  return translateSystemPrompt(input.systemPrompt, input.language);
}

function detectChanges(input: SystemPromptPipelineInput): string {
  const detection = input.changeDetection;
  if (!detection) return input.systemPrompt;
  try {
    const entry = detectSystemPromptChange({
      sessionId: detection.sessionId,
      channel: input.channel,
      language: input.language,
      finalSystemPrompt: input.systemPrompt,
      structured: detection.structuredSegments,
      hasExistingEntry: detection.hasExistingEntry,
    });
    if (entry) detection.appendEntry(entry);
  } catch (error) {
    log.warn("system prompt change detection failed", {
      sessionId: detection.sessionId,
      error: String(error),
    });
  }
  return input.systemPrompt;
}

export const SYSTEM_PROMPT_PIPELINE_STEPS: readonly SystemPromptPipelineStep[] = [
  { id: "strip-preset-docs", run: stripPresetDocs },
  { id: "rewrite-prefix-override", run: rewritePrefixOverride },
  { id: "translate", run: translate },
  { id: "detect-changes", run: detectChanges },
];

export function runSystemPromptPipeline(input: SystemPromptPipelineInput): string {
  return SYSTEM_PROMPT_PIPELINE_STEPS.reduce(
    (systemPrompt, step) => step.run({ ...input, systemPrompt }),
    input.systemPrompt,
  );
}
