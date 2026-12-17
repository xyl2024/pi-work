import { stripDefaultSystemPromptSections, stripPiDocumentationSection } from "../../shared/system-prompt-segments";
import { translateSystemPrompt } from "../system-prompt-i18n";
import type { SystemPromptChannel } from "./segments";

export type SystemPromptPipelineStepId = "strip-preset-docs" | "rewrite-prefix-override" | "translate";

export type SystemPromptPipelineInput = {
  systemPrompt: string;
  channel: SystemPromptChannel;
  prefix: string | null;
  override: (() => string) | null;
  stripDefaultSections: boolean;
  piDocsManaged: boolean;
  piDocsEnabled: () => boolean;
  language: "en" | "zh";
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

export const SYSTEM_PROMPT_PIPELINE_STEPS: readonly SystemPromptPipelineStep[] = [
  { id: "strip-preset-docs", run: stripPresetDocs },
  { id: "rewrite-prefix-override", run: rewritePrefixOverride },
  { id: "translate", run: translate },
];

export function runSystemPromptPipeline(input: SystemPromptPipelineInput): string {
  return SYSTEM_PROMPT_PIPELINE_STEPS.reduce(
    (systemPrompt, step) => step.run({ ...input, systemPrompt }),
    input.systemPrompt,
  );
}
