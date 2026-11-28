import { describe, expect, it } from "vitest";
import { COMMON_TIMEZONES, readSchedulerOptions, type SchedulerOptionsModels } from "@/lib/server/scheduler/options";

const models: SchedulerOptionsModels = {
  available: [{ provider: "anthropic", id: "claude-sonnet", name: "Claude Sonnet" }],
  thinkingLevels: { "anthropic:claude-sonnet": ["off", "low", "high"] },
  defaultModel: { provider: "anthropic", modelId: "claude-sonnet" },
};

const permissive = {
  readModels: async () => models,
  readCwdToolSelection: () => ["read", "bash"] as string[],
  readAllowedRoots: async () => new Set(["/srv/one", "/srv/two"]),
  serverTimezone: () => "Asia/Shanghai",
};

describe("readSchedulerOptions", () => {
  it("默认不给工具清单，也不去现拉", async () => {
    let probes = 0;
    const options = await readSchedulerOptions({}, {
      ...permissive,
      listTools: async () => {
        probes += 1;
        return [{ name: "read", description: "read a file" }];
      },
    });
    expect(options.tools).toBeNull();
    expect(probes).toBe(0);
    expect(options.errors.tools).toBeNull();
  });

  it("withTools 为真时才现拉工具清单", async () => {
    const options = await readSchedulerOptions({ cwd: "/srv/one", withTools: true }, {
      ...permissive,
      listTools: async () => [{ name: "read", description: "read a file" }, { name: "bash", description: null }],
    });
    expect(options.tools).toEqual([
      { name: "read", description: "read a file" },
      { name: "bash", description: "" },
    ]);
    expect(options.errors.tools).toBeNull();
  });

  it("工具清单拉取失败时其余选项照常返回", async () => {
    const options = await readSchedulerOptions({ cwd: "/srv/one", withTools: true }, {
      ...permissive,
      listTools: async () => {
        throw new Error("probe exploded");
      },
    });
    expect(options.tools).toBeNull();
    expect(options.errors.tools).toBe("probe exploded");
    expect(options.models.available).toHaveLength(1);
    expect(options.permissionModes.default).toBe("auto_deny");
    expect(options.allowedRoots).toEqual(["/srv/one", "/srv/two"]);
    expect(options.timezones.server).toBe("Asia/Shanghai");
  });

  it("时区只给一小组常用时区加服务器时区，不是全量 IANA 列表", async () => {
    const options = await readSchedulerOptions({}, permissive);
    expect(options.timezones.server).toBe("Asia/Shanghai");
    expect(options.timezones.common).toContain("Asia/Shanghai");
    expect(options.timezones.common).toContain("UTC");
    expect(options.timezones.common.length).toBe(COMMON_TIMEZONES.length);
    expect(options.timezones.common.length).toBeLessThan(20);
    expect(Intl.supportedValuesOf("timeZone").length).toBeGreaterThan(options.timezones.common.length);
  });

  it("权限档位给出两个取值与默认值", async () => {
    const options = await readSchedulerOptions({}, permissive);
    expect(options.permissionModes.values).toEqual(["full_access", "auto_deny"]);
    expect(options.permissionModes.default).toBe("auto_deny");
  });

  it("给出指定目录的默认工具选择", async () => {
    const options = await readSchedulerOptions({ cwd: "/srv/one" }, permissive);
    expect(options.cwd).toEqual({ path: "/srv/one", toolSelection: ["read", "bash"] });
  });

  it("没指定目录时没有目录默认值", async () => {
    const options = await readSchedulerOptions({}, permissive);
    expect(options.cwd).toBeNull();
  });

  it("模型现拉失败时降级为空并记下错误，其余选项不受影响", async () => {
    const options = await readSchedulerOptions({}, {
      ...permissive,
      readModels: async () => {
        throw new Error("no runtime");
      },
    });
    expect(options.models).toEqual({ available: [], thinkingLevels: {}, defaultModel: null });
    expect(options.errors.models).toBe("no runtime");
    expect(options.allowedRoots).toHaveLength(2);
  });

  it("列出可用的通知渠道，供模型在问句里报出通知目标", async () => {
    const options = await readSchedulerOptions({}, {
      ...permissive,
      listNotificationChannels: () => ["wechat"],
    });
    expect(options.notifications.channels).toEqual(["wechat"]);
  });

  it("通知渠道读不到时降级为空列表，不拖垮其余选项", async () => {
    const options = await readSchedulerOptions({}, {
      ...permissive,
      listNotificationChannels: () => {
        throw new Error("channel registry unavailable");
      },
    });
    expect(options.notifications.channels).toEqual([]);
    expect(options.models.available).toHaveLength(1);
  });
});
