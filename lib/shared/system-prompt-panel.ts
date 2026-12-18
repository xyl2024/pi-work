import { promptInjectionSectionName } from "./system-prompt-injections";
import {
  splitBaseBlocks,
  splitSystemPrompt,
  SYSTEM_PROMPT_SEGMENT_LABEL_KEYS,
  type SystemPromptSegmentId,
} from "./system-prompt-segments";

export interface PromptPanelInjection {
  id: string;
  labelKey?: string;
  text: string;
}

export interface PromptPanelItem {
  rowId: string;
  labelKey: string;
  mono: boolean;
  text: string;
  injection: boolean;
}

function blockLabelKey(anchor: string | null): string {
  const id = anchor && anchor in SYSTEM_PROMPT_SEGMENT_LABEL_KEYS ? anchor : "base";
  return SYSTEM_PROMPT_SEGMENT_LABEL_KEYS[id as SystemPromptSegmentId];
}

export function buildPromptPanelItems(
  systemPrompt: string,
  injections: readonly PromptPanelInjection[] = [],
): PromptPanelItem[] {
  const items: PromptPanelItem[] = [];
  const injectionBySection = new Map(injections.map((entry) => [promptInjectionSectionName(entry.id), entry]));
  for (const segment of splitSystemPrompt(systemPrompt)) {
    if (segment.kind === "agents") {
      items.push({
        rowId: `agents:${segment.path}`,
        labelKey: segment.path,
        mono: true,
        text: segment.text,
        injection: false,
      });
      continue;
    }
    for (const block of splitBaseBlocks(segment.text)) {
      if (!block.text.trim()) continue;
      const injection = block.anchor ? injectionBySection.get(block.anchor) : undefined;
      if (injection) {
        items.push({
          rowId: injection.id,
          labelKey: injection.labelKey ?? injection.id,
          mono: false,
          text: injection.text,
          injection: true,
        });
        continue;
      }
      const injectedPlaceholder = block.anchor?.startsWith("injected_") === true;
      items.push({
        rowId: injectedPlaceholder ? "base" : (block.anchor ?? "base"),
        labelKey: injectedPlaceholder ? SYSTEM_PROMPT_SEGMENT_LABEL_KEYS.base : blockLabelKey(block.anchor),
        mono: false,
        text: block.text,
        injection: false,
      });
    }
  }
  return items;
}
