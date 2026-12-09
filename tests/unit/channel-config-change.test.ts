import { describe, expect, it } from "vitest";
import { channelExecutionChangeSummary } from "@/lib/shared/channel-config-change";
import { defaultChannelExecutionConfig, type ChannelExecutionConfig } from "@/lib/shared/channel-execution-config";

function config(overrides: Partial<ChannelExecutionConfig> = {}): ChannelExecutionConfig {
  return { ...defaultChannelExecutionConfig(), ...overrides };
}

describe("channelExecutionChangeSummary", () => {
  it("reports nothing when the patch changes nothing", () => {
    expect(channelExecutionChangeSummary(config(), config())).toBeNull();
  });

  it("names the tool set before and after", () => {
    expect(
      channelExecutionChangeSummary(config({ toolNames: ["bash"] }), config({ toolNames: ["bash", "read", "edit"] })),
    ).toBe("工具集：[bash] → [bash, read, edit]");
  });

  it("says all tools instead of listing them", () => {
    expect(channelExecutionChangeSummary(config(), config({ toolNames: ["bash", "read"] }))).toBe(
      "工具集：全部工具 → [bash, read]",
    );
    expect(channelExecutionChangeSummary(config({ toolNames: ["bash"] }), config())).toBe(
      "工具集：[bash] → 全部工具",
    );
  });

  it("describes a sandbox tier in the same two sentences the panel offers", () => {
    expect(
      channelExecutionChangeSummary(
        config({ sandboxPolicy: { mode: "workspace-write", approval: "never" } }),
        config({ sandboxPolicy: { mode: "full-access", approval: "never" } }),
      ),
    ).toBe("沙箱：自动拒绝危险动作 → 完全访问");
  });

  it("says following the default when a model or thinking level is unset", () => {
    expect(channelExecutionChangeSummary(config(), config({ modelProvider: "anthropic", modelId: "claude-sonnet" }))).toBe(
      "模型：跟随默认 → anthropic/claude-sonnet",
    );
    expect(channelExecutionChangeSummary(config({ thinkingLevel: "low" }), config())).toBe("推理强度：low → 跟随默认");
  });

  it("reports the working directory", () => {
    expect(channelExecutionChangeSummary(config(), config({ workspaceId: "/work/team" }))).toBe(
      "工作目录：未设置 → /work/team",
    );
  });

  it("joins several changes in one line", () => {
    expect(
      channelExecutionChangeSummary(config(), config({ thinkingLevel: "high", toolNames: ["read"] })),
    ).toBe("推理强度：跟随默认 → high；工具集：全部工具 → [read]");
  });

  it("ignores fields the patch left alone", () => {
    const before = config({ workspaceId: "/work/team", toolNames: ["bash"], thinkingLevel: "low" });
    expect(channelExecutionChangeSummary(before, { ...before, toolNames: ["bash", "read"] })).toBe(
      "工具集：[bash] → [bash, read]",
    );
  });
});
