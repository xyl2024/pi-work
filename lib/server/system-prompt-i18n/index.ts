import { PI_CORE_PROMPT_TRANSLATIONS } from "./dict-pi-core";
import { PI_WORK_PROMPT_TRANSLATIONS } from "./dict-pi-work";
import type { AgentLanguage } from "@/lib/shared/config-types";
import type { PromptTranslationEntry } from "./dict-types";

export type { PromptTranslationEntry };

export type PromptLanguage = AgentLanguage;

const TRANSLATION_ENTRIES: PromptTranslationEntry[] = [
  ...PI_CORE_PROMPT_TRANSLATIONS,
  ...PI_WORK_PROMPT_TRANSLATIONS,
];

const SORTED_ENTRIES = [...TRANSLATION_ENTRIES].sort((a, b) => b.en.length - a.en.length);

export function translateSystemPrompt(prompt: string, language: PromptLanguage): string {
  if (language !== "zh") return prompt;
  let out = prompt;
  for (const entry of SORTED_ENTRIES) {
    if (!entry.en) continue;
    out = out.split(entry.en).join(entry.zh);
  }
  return out;
}
