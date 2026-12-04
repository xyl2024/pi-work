import { describe, expect, it } from "vitest";
import { MAX_WECHAT_TEXT, WECHAT_USER_SUFFIX } from "@/lib/server/self-tools/channel-actions";
import {
  PLATFORM_CAPABILITIES,
  PLATFORM_CAPABILITY_NAMES,
  capabilityArguments,
} from "@/lib/server/self-tools/platform-capabilities";
import { piWorkCallTool, runPiWorkCall } from "@/lib/server/self-tools/pi-work-call";

interface ObjectSchema {
  type?: string;
  additionalProperties?: boolean;
  properties?: Record<string, { description?: string; pattern?: string; maxLength?: number }>;
}

const capabilitySchema = (name: string): ObjectSchema =>
  PLATFORM_CAPABILITIES[name as keyof typeof PLATFORM_CAPABILITIES].parameters as ObjectSchema;

const declaredFields: Record<string, string[]> = {
  list_recent_sessions: ["limit"],
  list_active_sessions: [],
  get_session_info: ["sessionId"],
  list_scheduled_tasks: [],
  get_scheduled_task: ["taskId"],
  list_task_runs: ["limit", "taskId"],
  get_scheduled_task_options: ["cwd", "withTools"],
  propose_scheduled_task_change: [
    "clearFields",
    "cron",
    "cwd",
    "enabled",
    "kind",
    "maxLifetimeMs",
    "modelId",
    "name",
    "notification",
    "permissionMode",
    "prompt",
    "provider",
    "taskId",
    "thinkingLevel",
    "timezone",
    "toolNames",
  ],
  commit_scheduled_task_change: ["proposeId"],
  list_channels: [],
  send_wechat_message: ["channelId", "recipientId", "text"],
};

describe("平台能力注册表", () => {
  it("十一个平台能力全部登记，各自带着摘要、检索词与执行函数", () => {
    expect(PLATFORM_CAPABILITY_NAMES).toHaveLength(11);
    for (const name of PLATFORM_CAPABILITY_NAMES) {
      expect(name).toMatch(/^[a-z][a-z_]*$/);
      const capability = PLATFORM_CAPABILITIES[name];
      expect(capability.summary.trim().length, name).toBeGreaterThan(0);
      for (const keyword of capability.keywords) expect(keyword.trim().length, name).toBeGreaterThan(0);
      expect(typeof capability.run, name).toBe("function");
    }
  });

  it("每个能力的参数 schema 只含自己的字段，且拒绝多余字段", () => {
    for (const name of PLATFORM_CAPABILITY_NAMES) {
      const schema = capabilitySchema(name);
      expect(schema.type, name).toBe("object");
      expect(schema.additionalProperties, name).toBe(false);
      expect(Object.keys(schema.properties ?? {}).sort(), name).toEqual(declaredFields[name]);
    }
  });

  it("每个字段都自带说明，好让模型不看工具描述也知道填什么", () => {
    for (const name of PLATFORM_CAPABILITY_NAMES) {
      for (const [field, fieldSchema] of Object.entries(capabilitySchema(name).properties ?? {})) {
        expect(fieldSchema.description?.trim(), `${name}.${field}`).toBeTruthy();
      }
    }
  });

  it("发微信的正文长度与收件人后缀写在该能力的 schema 里", () => {
    const properties = capabilitySchema("send_wechat_message").properties ?? {};
    expect(properties.text?.maxLength).toBe(MAX_WECHAT_TEXT);
    const pattern = new RegExp(properties.recipientId?.pattern ?? "");
    expect(pattern.test(`wxid_alice${WECHAT_USER_SUFFIX}`)).toBe(true);
    expect(pattern.test("wxid_alice")).toBe(false);
  });

  it("工具级的每条纪律都挂在某个能力上，没有孤儿纪律", () => {
    const attached = PLATFORM_CAPABILITY_NAMES.flatMap((name) => PLATFORM_CAPABILITIES[name].guidelines);
    for (const name of PLATFORM_CAPABILITY_NAMES) {
      for (const guideline of PLATFORM_CAPABILITIES[name].guidelines) {
        expect(guideline.trim().length, name).toBeGreaterThan(0);
        expect(guideline, name).not.toContain("\n");
      }
    }
    const toolGuidelines = piWorkCallTool.promptGuidelines ?? [];
    expect(toolGuidelines).toHaveLength(12);
    for (const guideline of toolGuidelines) expect(attached).toContain(guideline);
    expect(new Set(attached).size).toBe(toolGuidelines.length);
  });

  it("顶层 action 与注册表同源：注册表有的名字，工具就收", () => {
    const parameters = piWorkCallTool.parameters as ObjectSchema & {
      properties?: Record<string, { description?: string; anyOf?: { const?: string }[] }>;
    };
    const action = parameters.properties?.action;
    const literals = (action?.anyOf ?? []).map((member) => member.const);
    expect(literals).toEqual([...PLATFORM_CAPABILITY_NAMES, "call", "search"]);
    for (const name of PLATFORM_CAPABILITY_NAMES) expect(action?.description).toContain(`'${name}'`);
    expect(action?.description).toContain("'call'");
    expect(action?.description).toContain("'search'");
    expect(Object.keys(parameters.properties ?? {})).toEqual(
      expect.arrayContaining(["action", "arguments", "name", "query"]),
    );
  });

  it("工具描述一行一个能力，名字与半句摘要都从注册表派生", () => {
    for (const name of PLATFORM_CAPABILITY_NAMES) {
      expect(piWorkCallTool.description).toContain(`${name} — ${PLATFORM_CAPABILITIES[name].summary}`);
    }
  });

  it("有真实外部副作用的能力在摘要里明写", () => {
    expect(PLATFORM_CAPABILITIES.send_wechat_message.summary).toMatch(/cannot be unsent/);
    expect(PLATFORM_CAPABILITIES.commit_scheduled_task_change.summary).toMatch(/full_access/);
    expect(PLATFORM_CAPABILITIES.propose_scheduled_task_change.summary).toMatch(/without writing anything/);
  });

  it("检索词只用于召回，不进工具描述", () => {
    const keywordOnly = PLATFORM_CAPABILITY_NAMES.flatMap((name) => PLATFORM_CAPABILITIES[name].keywords).filter(
      (keyword) => keyword === "jobs" || keyword === "executions",
    );
    expect(keywordOnly.length).toBeGreaterThan(0);
    for (const keyword of keywordOnly) expect(piWorkCallTool.description.toLowerCase()).not.toContain(keyword);
  });

  it("薄适配层只把该能力声明过的字段交出去", () => {
    const args = capabilityArguments("send_wechat_message", {
      action: "send_wechat_message",
      channelId: "channel-1",
      recipientId: `wxid_alice${WECHAT_USER_SUFFIX}`,
      text: "hi",
      kind: "create",
      taskId: "task-1",
    });
    expect(args).toEqual({
      channelId: "channel-1",
      recipientId: `wxid_alice${WECHAT_USER_SUFFIX}`,
      text: "hi",
    });
  });

  it("能力经由注册表执行", async () => {
    const result = await runPiWorkCall({ action: "call", name: "list_active_sessions", arguments: {} });
    expect(result.details.action).toBe("list_active_sessions");
    expect(result.content[0].text.length).toBeGreaterThan(0);
  });
});
