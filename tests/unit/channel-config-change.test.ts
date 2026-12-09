import { describe, expect, it } from "vitest";
import {
  channelExecutionChanges,
  encodeChannelConfigChange,
  formatChannelConfigChangeDetail,
  parseChannelConfigChange,
} from "@/lib/shared/channel-config-change";
import { defaultChannelExecutionConfig, type ChannelExecutionConfig } from "@/lib/shared/channel-execution-config";
import { EN_TRANSLATIONS, ZH_TRANSLATIONS } from "@/lib/shared/i18n-dict";

type Translate = (key: string, params?: Record<string, string | number>) => string;

function translator(dict: Record<string, string>): Translate {
  return (key, params) =>
    (dict[key] ?? key).replace(/\{(\w+)\}/g, (match, name: string) =>
      params && name in params ? String(params[name]) : match,
    );
}

const zh = translator(ZH_TRANSLATIONS as Record<string, string>);
const en = translator(EN_TRANSLATIONS as Record<string, string>);

function config(overrides: Partial<ChannelExecutionConfig> = {}): ChannelExecutionConfig {
  return { ...defaultChannelExecutionConfig(), ...overrides };
}

function detailOf(before: ChannelExecutionConfig, after: ChannelExecutionConfig, t: Translate): string {
  const encoded = encodeChannelConfigChange(channelExecutionChanges(before, after));
  return formatChannelConfigChangeDetail(encoded, t);
}

describe("channelExecutionChanges", () => {
  it("reports nothing when the patch changes nothing", () => {
    expect(channelExecutionChanges(config(), config())).toEqual([]);
  });

  it("names the field and both values, without any wording", () => {
    expect(channelExecutionChanges(config({ toolNames: ["bash"] }), config({ toolNames: ["bash", "read"] }))).toEqual([
      { field: "toolNames", before: ["bash"], after: ["bash", "read"] },
    ]);
    expect(
      channelExecutionChanges(
        config({ sandboxPolicy: { mode: "workspace-write", approval: "never" } }),
        config({ sandboxPolicy: { mode: "full-access", approval: "never" } }),
      ),
    ).toEqual([
      {
        field: "sandboxPolicy",
        before: { mode: "workspace-write", approval: "never" },
        after: { mode: "full-access", approval: "never" },
      },
    ]);
  });

  it("reports every field the patch touched, in panel order", () => {
    expect(
      channelExecutionChanges(
        config(),
        config({ workspaceId: "/work/team", modelProvider: "anthropic", modelId: "x", thinkingLevel: "high" }),
      ),
    ).toEqual([
      { field: "workspace", before: null, after: "/work/team" },
      { field: "model", before: null, after: "anthropic/x" },
      { field: "thinkingLevel", before: null, after: "high" },
    ]);
  });

  it("ignores fields the patch left alone", () => {
    const before = config({ workspaceId: "/work/team", toolNames: ["bash"], thinkingLevel: "low" });

    expect(channelExecutionChanges(before, { ...before, toolNames: ["bash", "read"] })).toEqual([
      { field: "toolNames", before: ["bash"], after: ["bash", "read"] },
    ]);
  });
});

describe("channel config change detail", () => {
  it("survives a round trip through the stored form", () => {
    const changes = channelExecutionChanges(config(), config({ thinkingLevel: "high" }));

    expect(parseChannelConfigChange(encodeChannelConfigChange(changes))).toEqual(changes);
  });

  it("refuses a detail that is not one of its own structures", () => {
    expect(parseChannelConfigChange("/work/team")).toBeNull();
    expect(parseChannelConfigChange("")).toBeNull();
    expect(parseChannelConfigChange(JSON.stringify([{ field: "nope" }]))).toBeNull();
  });

  it("reads as a sentence in chinese", () => {
    expect(detailOf(config({ toolNames: ["bash"] }), config({ toolNames: ["bash", "read", "edit"] }), zh)).toBe(
      "工具集：[bash] → [bash, read, edit]",
    );
  });

  it("reads as a sentence in english", () => {
    expect(detailOf(config({ toolNames: ["bash"] }), config({ toolNames: ["bash", "read", "edit"] }), en)).toBe(
      "Tool set: [bash] → [bash, read, edit]",
    );
  });

  it("says all tools instead of listing them", () => {
    expect(detailOf(config(), config({ toolNames: ["bash", "read"] }), zh)).toBe("工具集：全部工具 → [bash, read]");
    expect(detailOf(config({ toolNames: ["bash"] }), config(), zh)).toBe("工具集：[bash] → 全部工具");
  });

  it("describes a sandbox tier in the same two sentences the panel offers", () => {
    expect(
      detailOf(
        config({ sandboxPolicy: { mode: "workspace-write", approval: "never" } }),
        config({ sandboxPolicy: { mode: "full-access", approval: "never" } }),
        zh,
      ),
    ).toBe("沙箱模式：自动拒绝危险动作 → 完全访问");
    expect(
      detailOf(
        config({ sandboxPolicy: { mode: "workspace-write", approval: "never" } }),
        config({ sandboxPolicy: { mode: "full-access", approval: "never" } }),
        en,
      ),
    ).toBe("Sandbox mode: Auto-deny risky actions → Full access");
  });

  it("says following the default when a model or thinking level is unset", () => {
    expect(detailOf(config(), config({ modelProvider: "anthropic", modelId: "claude-sonnet" }), zh)).toBe(
      "模型：跟随默认 → anthropic/claude-sonnet",
    );
    expect(detailOf(config({ thinkingLevel: "low" }), config(), en)).toBe(
      "Thinking level: low → Follow default",
    );
  });

  it("reports the working directory", () => {
    expect(detailOf(config(), config({ workspaceId: "/work/team" }), zh)).toBe("工作目录：未设置 → /work/team");
  });

  it("joins several changes in one line", () => {
    expect(detailOf(config(), config({ thinkingLevel: "high", toolNames: ["read"] }), zh)).toBe(
      "推理强度：跟随默认 → high；工具集：全部工具 → [read]",
    );
    expect(detailOf(config(), config({ thinkingLevel: "high", toolNames: ["read"] }), en)).toBe(
      "Thinking level: Follow default → high; Tool set: All tools → [read]",
    );
  });

  it("shows a detail from an older channel unchanged", () => {
    expect(formatChannelConfigChangeDetail("/work/team", zh)).toBe("/work/team");
  });
});
