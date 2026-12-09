import { describe, expect, it } from "vitest";
import { filterChannels } from "@/lib/shared/channels-filter";
import type { ChannelRecord } from "@/lib/shared/channels/types";

function channel(overrides: Partial<ChannelRecord>): ChannelRecord {
  return {
    id: "ch",
    name: "Team",
    provider: "wechat",
    status: "connected",
    workspaceId: null,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    toolNames: "all",
    sandboxPolicy: { mode: "workspace-write", approval: "never" },
    currentSessionId: null,
    syncBuf: "",
    accountId: null,
    userId: null,
    createdAt: "",
    updatedAt: "",
    ...overrides,
  };
}

const CHANNELS = [
  channel({ id: "ch1", name: "Team Alpha", userId: "wxid_alpha" }),
  channel({ id: "ch2", name: "Team Beta", userId: "wxid_beta" }),
];

describe("filterChannels", () => {
  it("keeps every channel when the search is blank", () => {
    expect(filterChannels(CHANNELS, "")).toHaveLength(2);
    expect(filterChannels(CHANNELS, "   ")).toHaveLength(2);
  });

  it("matches the name without caring about case", () => {
    expect(filterChannels(CHANNELS, "alpha").map((item) => item.id)).toEqual(["ch1"]);
    expect(filterChannels(CHANNELS, "  BETA ").map((item) => item.id)).toEqual(["ch2"]);
  });

  it("matches the bound wechat user", () => {
    expect(filterChannels(CHANNELS, "wxid_beta").map((item) => item.id)).toEqual(["ch2"]);
  });

  it("returns nothing when no channel matches", () => {
    expect(filterChannels(CHANNELS, "gamma")).toEqual([]);
  });
});
