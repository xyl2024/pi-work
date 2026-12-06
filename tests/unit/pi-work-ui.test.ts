import { describe, expect, it } from "vitest";
import {
  parsePiWorkUi,
  piWorkUiReplyChoice,
  piWorkUiReplyConfirm,
  PI_WORK_UI_REPLY_MARKER,
  PI_WORK_UI_SYSTEM_PROMPT_BLOCK,
} from "@/lib/shared/pi-work-ui";
import { PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK } from "@/lib/shared/pi-work-ui-tool-types";
import {
  composeAppendSystemPrompt,
  PI_WORK_ROLE_PROMPT_BLOCK,
  visualRepliesPromptBlock,
} from "@/lib/server/web-tool-guidance";

describe("parsePiWorkUi", () => {
  it("rejects empty and invalid json", () => {
    expect(parsePiWorkUi("")).toEqual({ ok: false, error: { reason: "empty" } });
    expect(parsePiWorkUi("{oops")).toEqual({ ok: false, error: { reason: "invalidJson" } });
  });

  it("rejects oversized blocks", () => {
    const big = JSON.stringify({ type: "text", text: "x".repeat(17000) });
    expect(parsePiWorkUi(big)).toEqual({ ok: false, error: { reason: "tooLarge" } });
  });

  it("parses a full stack tree", () => {
    const source = JSON.stringify({
      type: "stack",
      title: "demo",
      children: [
        { type: "row", children: [
          { type: "metric", label: "cpu", value: "12.5%" },
          { type: "metric", label: "mem", value: 2048, tone: "success", caption: "MB" },
        ] },
        { type: "chart", kind: "line", categories: ["a", "b"], series: [{ name: "t", values: [1, 2] }], unit: "ms" },
        { type: "compare", items: [
          { title: "A", rows: [["cost", 1]] },
          { title: "B", rows: { cost: 2 } },
        ] },
        { type: "steps", items: ["one", { label: "two", status: "running" }] },
        { type: "callout", text: "hi", tone: "tip" },
        { type: "options", options: ["yes", { label: "no", description: "nope" }], freetext: true },
        { type: "confirm", confirmLabel: "go" },
      ],
    });
    const result = parsePiWorkUi(source);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.root.kind).toBe("stack");
    expect(result.truncations).toEqual([]);
    if (result.root.kind !== "stack") return;
    const row = result.root.children[0];
    expect(row.kind).toBe("row");
    if (row.kind !== "row") return;
    const metric = row.children[1];
    expect(metric.kind).toBe("metric");
    if (metric.kind !== "metric") return;
    expect(metric.value).toBe("2,048");
    expect(metric.tone).toBe("good");
    const chart = result.root.children[1];
    expect(chart.kind).toBe("chart");
    if (chart.kind !== "chart") return;
    expect(chart.chartKind).toBe("line");
    expect(chart.series[0]?.values).toEqual([1, 2]);
    const compare = result.root.children[2];
    expect(compare.kind).toBe("compare");
    if (compare.kind !== "compare") return;
    expect(compare.items[1]?.rows).toEqual([["cost", "2"]]);
    const steps = result.root.children[3];
    if (steps.kind !== "steps") return;
    expect(steps.items[1]?.status).toBe("current");
    const callout = result.root.children[4];
    if (callout.kind !== "callout") return;
    expect(callout.tone).toBe("info");
    const options = result.root.children[5];
    if (options.kind !== "options") return;
    expect(options.id).toBe("options");
    expect(options.freetext).toBe(true);
    expect(options.options).toEqual([{ label: "yes", description: null }, { label: "no", description: "nope" }]);
    const confirm = result.root.children[6];
    expect(confirm.kind).toBe("confirm");
    if (confirm.kind !== "confirm") return;
    expect(confirm.confirmLabel).toBe("go");
  });

  it("relaxes trailing commas and comments", () => {
    const result = parsePiWorkUi('{\n  // note\n  "type": "text",\n  "text": "hi",\n}');
    expect(result.ok).toBe(true);
  });

  it("reports unknown types with a path", () => {
    const result = parsePiWorkUi(JSON.stringify({ type: "table", rows: [] }));
    expect(result).toEqual({ ok: false, error: { reason: "unknownType", path: "root.type", type: "table" } });
  });

  it("treats a bare array as a stack", () => {
    const result = parsePiWorkUi(JSON.stringify([{ type: "text", text: "a" }, { type: "text", text: "b" }]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.root.kind).toBe("stack");
  });

  it("truncates children, options and chart points", () => {
    const children = Array.from({ length: 20 }, () => ({ type: "text", text: "x" }));
    const result = parsePiWorkUi(JSON.stringify({ type: "stack", children }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.truncations).toEqual([{ kind: "children", limit: 16 }]);

    const options = Array.from({ length: 10 }, (_, i) => `opt ${i}`);
    const optionsResult = parsePiWorkUi(JSON.stringify({ type: "options", options }));
    if (!optionsResult.ok) throw new Error("options should parse");
    if (optionsResult.root.kind !== "options") return;
    expect(optionsResult.root.options.length).toBe(8);
    expect(optionsResult.truncations).toEqual([{ kind: "options", limit: 8 }]);

    const values = Array.from({ length: 70 }, (_, i) => i);
    const chartResult = parsePiWorkUi(JSON.stringify({ type: "chart", categories: ["a"], series: [{ values }] }));
    if (!chartResult.ok) throw new Error("chart should parse");
    if (chartResult.root.kind !== "chart") return;
    expect(chartResult.root.series[0]?.values.length).toBe(60);
    expect(chartResult.truncations).toEqual([{ kind: "points", limit: 60 }]);
  });

  it("dedups option labels", () => {
    const result = parsePiWorkUi(JSON.stringify({ type: "options", options: ["a", "a", "b"] }));
    if (!result.ok) throw new Error("should parse");
    if (result.root.kind !== "options") return;
    expect(result.root.options.map((o) => o.label)).toEqual(["a", "b"]);
  });
});

describe("pi-work-ui replies", () => {
  it("builds a choice reply", () => {
    expect(piWorkUiReplyChoice({ labels: ["Plan A", "Plan B"] })).toBe(
      `${PI_WORK_UI_REPLY_MARKER}\nChoice: Plan A, Plan B`,
    );
  });

  it("builds a choice reply with title and freetext", () => {
    expect(piWorkUiReplyChoice({ title: "deploy", labels: ["A"], freetext: " wait", choiceLabel: "选择", otherLabel: "其他" })).toBe(
      `${PI_WORK_UI_REPLY_MARKER}\ndeploy\n选择: A\n其他: wait`,
    );
  });

  it("builds confirm replies", () => {
    expect(piWorkUiReplyConfirm({ confirmed: true, label: "go", defaultLabel: "Confirm", confirmWord: "Confirm" })).toBe(
      `${PI_WORK_UI_REPLY_MARKER}\nConfirm: go`,
    );
    expect(piWorkUiReplyConfirm({ confirmed: false, label: "Cancel", defaultLabel: "Cancel", cancelWord: "Cancel" })).toBe(
      `${PI_WORK_UI_REPLY_MARKER}\nCancel`,
    );
  });
});

describe("visual replies prompt injection", () => {
  it("appends the ui block last for default sessions", () => {
    const out = composeAppendSystemPrompt({
      mode: "default",
      baseAppend: ["base"],
      sessionBlocks: ["session"],
      webBlocks: ["web"],
      memoryBlock: "memory",
      uiBlock: PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    });
    expect(out).toEqual([
      PI_WORK_ROLE_PROMPT_BLOCK,
      "base",
      "session",
      "web",
      "memory",
      PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    ]);
  });

  it("omits the ui block when disabled", () => {
    const out = composeAppendSystemPrompt({
      mode: "default",
      baseAppend: ["base"],
      sessionBlocks: [],
      webBlocks: [],
      memoryBlock: "memory",
      uiBlock: visualRepliesPromptBlock(false, () => true),
    });
    expect(out).toEqual([PI_WORK_ROLE_PROMPT_BLOCK, "base", "memory"]);
  });

  it("omits the ui block when the tool is not in the session", () => {
    expect(visualRepliesPromptBlock(true, (name) => name !== "pi-work_ui")).toBeNull();
  });

  it("injects the ui block when the switch is on and the tool is present", () => {
    expect(visualRepliesPromptBlock(true, (name) => name === "pi-work_ui")).toBe(
      PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK,
    );
  });

  it("injects the tool block instead of the legacy fence block", () => {
    const block = visualRepliesPromptBlock(true, () => true)!;
    expect(block).not.toBe(PI_WORK_UI_SYSTEM_PROMPT_BLOCK);
    expect(block).not.toContain("fenced");
    expect(block).toContain("`pi-work_ui` tool");
  });
});

describe("pi-work_ui tool prompt block", () => {
  const block = PI_WORK_UI_TOOL_SYSTEM_PROMPT_BLOCK;

  it("spells out the call order", () => {
    const list = block.indexOf("action: \"list\"");
    const search = block.indexOf("`search`");
    const schema = block.indexOf("`get_schema`");
    const render = block.indexOf("`render`");
    expect(list).toBeGreaterThan(-1);
    expect(search).toBeGreaterThan(list);
    expect(schema).toBeGreaterThan(search);
    expect(render).toBeGreaterThan(schema);
  });

  it("asks for one card instead of several and for self-repair on failure", () => {
    expect(block).toContain("one card");
    expect(block).toMatch(/fix the program/);
    expect(block).toMatch(/Never stop to ask the user/);
  });

  it("names the root component and the confirmation shape", () => {
    expect(block).toContain("Stack");
    expect(block).toContain("one line of confirmation");
  });

  it("stays english only", () => {
    expect(/\p{Script=Han}/u.test(block)).toBe(false);
  });
});
