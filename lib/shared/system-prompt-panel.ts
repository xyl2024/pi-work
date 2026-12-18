import { promptInjectionSectionName, type PromptInjectionDisplay } from "./system-prompt-injections";
import {
  splitBaseBlocks,
  splitSystemPrompt,
  SYSTEM_PROMPT_SEGMENT_LABEL_KEYS,
  type SystemPromptSegmentId,
} from "./system-prompt-segments";

export type PromptPanelItemKind = "segment" | "agents" | "injection";

export interface PromptPanelItem {
  rowId: string;
  kind: PromptPanelItemKind;
  labelKey?: string;
  label?: string;
  mono: boolean;
  text: string;
}

function blockLabelKey(anchor: string | null): string {
  const id = anchor && anchor in SYSTEM_PROMPT_SEGMENT_LABEL_KEYS ? anchor : "base";
  return SYSTEM_PROMPT_SEGMENT_LABEL_KEYS[id as SystemPromptSegmentId];
}

export function buildPromptPanelItems(
  systemPrompt: string,
  injections: readonly PromptInjectionDisplay[] = [],
): PromptPanelItem[] {
  const items: PromptPanelItem[] = [];
  const injectionBySection = new Map(injections.map((entry) => [promptInjectionSectionName(entry.id), entry]));
  for (const segment of splitSystemPrompt(systemPrompt)) {
    if (segment.kind === "agents") {
      items.push({
        rowId: `agents:${segment.path}`,
        kind: "agents",
        labelKey: segment.path,
        mono: true,
        text: segment.text,
      });
      continue;
    }
    for (const block of splitBaseBlocks(segment.text)) {
      if (!block.text.trim()) continue;
      const injection = block.anchor ? injectionBySection.get(block.anchor) : undefined;
      if (injection) {
        items.push({
          rowId: injection.id,
          kind: "injection",
          ...(injection.label !== undefined ? { label: injection.label } : {}),
          mono: false,
          text: injection.text,
        });
        continue;
      }
      const injectedPlaceholder = block.anchor?.startsWith("injected_") === true;
      items.push({
        rowId: injectedPlaceholder ? "base" : (block.anchor ?? "base"),
        kind: "segment",
        labelKey: injectedPlaceholder ? SYSTEM_PROMPT_SEGMENT_LABEL_KEYS.base : blockLabelKey(block.anchor),
        mono: false,
        text: block.text,
      });
    }
  }
  return items;
}
