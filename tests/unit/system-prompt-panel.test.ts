import { describe, expect, it } from "vitest";
import { buildPromptPanelItems } from "@/lib/shared/system-prompt-panel";
import { SYSTEM_PROMPT_SEGMENT_LABEL_KEYS } from "@/lib/shared/system-prompt-segments";

const inject = (id: string, body: string) => `<injected_${id}>\n${body}\n</injected_${id}>`;

const PROMPT = [
  "<tools>\n- read: Read\n</tools>",
  "<addendum>\nAPPEND\n</addendum>",
  "<cwd>\n/repo\n</cwd>",
  inject("reminder", "INJECTED BODY"),
].join("\n\n");

describe("buildPromptPanelItems", () => {
  it("lists an active injection with its full text under the shared source:id label", () => {
    const items = buildPromptPanelItems(PROMPT, [{ id: "reminder", label: "tool:reminder", text: "INJECTED BODY" }]);

    expect(items.map((item) => item.rowId)).toEqual(["available-tools", "append", "cwd", "reminder"]);
    expect(items.find((item) => item.rowId === "reminder")).toEqual({
      rowId: "reminder",
      kind: "injection",
      label: "tool:reminder",
      mono: false,
      text: "INJECTED BODY",
    });
    expect(items.find((item) => item.rowId === "append")?.text).toBe("APPEND");
  });

  it("derives panel labels from the single segment vocabulary and never leaks wrapper tags", () => {
    const items = buildPromptPanelItems(PROMPT);

    expect(items.some((item) => item.text.includes("<injected_"))).toBe(false);
    expect(items.map((item) => [item.rowId, item.labelKey])).toEqual([
      ["available-tools", SYSTEM_PROMPT_SEGMENT_LABEL_KEYS["available-tools"]],
      ["append", SYSTEM_PROMPT_SEGMENT_LABEL_KEYS.append],
      ["cwd", SYSTEM_PROMPT_SEGMENT_LABEL_KEYS.cwd],
      ["base", SYSTEM_PROMPT_SEGMENT_LABEL_KEYS.base],
    ]);
    expect(items[items.length - 1].text).toBe("INJECTED BODY");
  });
});
