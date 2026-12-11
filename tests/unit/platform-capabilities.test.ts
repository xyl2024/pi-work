import { describe, expect, it, vi } from "vitest";
import type { SchedulerCapability } from "@/lib/server/scheduler/capability";
import type { ScheduledTask } from "@/lib/server/scheduler/store";
import { piWorkCallTool, runPiWorkCall } from "@/lib/server/self-tools/pi-work-call";
import { DINGTALK_SHARED_GUIDELINES } from "@/lib/server/self-tools/dingtalk-actions";
import {
  PLATFORM_CAPABILITIES,
  PLATFORM_CAPABILITY_NAMES,
  PLATFORM_SHARED_GUIDELINES,
} from "@/lib/server/self-tools/platform-capabilities";
import { MAX_WECHAT_TEXT, WECHAT_USER_SUFFIX } from "@/lib/server/self-tools/wechat-limits";

interface SchemaNode {
  type?: string;
  additionalProperties?: unknown;
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  anyOf?: (SchemaNode & { const?: string })[];
  $ref?: string;
  description?: string;
  pattern?: string;
  maxLength?: number;
}

const DESCRIPTION_LIMIT = 900;

const capabilitySchema = (name: string): SchemaNode =>
  PLATFORM_CAPABILITIES[name as keyof typeof PLATFORM_CAPABILITIES].parameters as SchemaNode;

function schemaViolations(node: SchemaNode, path: string, violations: string[]): string[] {
  if (node.$ref) violations.push(`${path} refers to ${node.$ref}`);
  if (node.type === "object" && node.additionalProperties !== false)
    violations.push(`${path} accepts undeclared fields`);
  for (const [field, child] of Object.entries(node.properties ?? {}))
    schemaViolations(child, `${path}.${field}`, violations);
  for (const [index, child] of (node.anyOf ?? []).entries())
    schemaViolations(child, `${path}.anyOf[${index}]`, violations);
  if (node.items) schemaViolations(node.items, `${path}[]`, violations);
  return violations;
}

const descriptionLines = piWorkCallTool.description.split("\n");
const capabilityNamesInDescription = PLATFORM_CAPABILITY_NAMES.filter((name) =>
  new RegExp(`\\b${name}\\b`).test(piWorkCallTool.description),
);

describe("平台能力注册表", () => {
  it("每个平台能力都登记了唯一的名字、摘要、检索词与执行函数", () => {
    expect(new Set(PLATFORM_CAPABILITY_NAMES).size).toBe(PLATFORM_CAPABILITY_NAMES.length);
    for (const name of PLATFORM_CAPABILITY_NAMES) {
      expect(name).toMatch(/^[a-z][a-z_]*$/);
      const capability = PLATFORM_CAPABILITIES[name];
      expect(capability.summary.trim().length, name).toBeGreaterThan(0);
      expect(capability.summary, name).not.toContain("\n");
      for (const keyword of capability.keywords) expect(keyword.trim().length, name).toBeGreaterThan(0);
      expect(typeof capability.run, name).toBe("function");
    }
  });

  it("每个能力的参数 schema 自包含：顶层是对象、逐层拒绝多余字段、不引用外部 schema", () => {
    for (const name of PLATFORM_CAPABILITY_NAMES) {
      const schema = capabilitySchema(name);
      expect(schema.type, name).toBe("object");
      expect(schema.additionalProperties, name).toBe(false);
      expect(schemaViolations(schema, name, []), name).toEqual([]);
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

  it("工具描述不再逐条列出能力，只留一句指路的话", () => {
    expect(piWorkCallTool.description).toMatch(/search/);
    expect(piWorkCallTool.description).not.toMatch(/^[a-z][a-z_]* — /m);
    for (const name of PLATFORM_CAPABILITY_NAMES) {
      expect(piWorkCallTool.description).not.toContain(PLATFORM_CAPABILITIES[name].summary);
    }
  });

  it("工具描述里一个能力名也不出现", () => {
    expect(capabilityNamesInDescription).toEqual([]);
  });

  it("工具描述在 900 字符以内，开场说明点到 search 与 call", () => {
    expect(piWorkCallTool.description.length).toBeLessThanOrEqual(DESCRIPTION_LIMIT);
    expect(descriptionLines[0]).toMatch(/search/i);
    expect(descriptionLines[0]).toMatch(/call/i);
  });

  it("有真实外部副作用的能力在摘要行里明写", () => {
    expect(PLATFORM_CAPABILITIES.send_wechat_message.summary).toMatch(/cannot be unsent/);
    expect(PLATFORM_CAPABILITIES.send_dingtalk_message.summary).toMatch(/cannot be unsent/);
    expect(PLATFORM_CAPABILITIES.change_scheduled_task.summary).toMatch(/writes immediately/);
  });

  it("每条纪律都挂在某个能力上，跨能力重复的只允许来自显式导出的共用集合", () => {
    for (const name of PLATFORM_CAPABILITY_NAMES) {
      for (const guideline of PLATFORM_CAPABILITIES[name].guidelines) {
        expect(guideline.trim().length, name).toBeGreaterThan(0);
        expect(guideline, name).not.toContain("\n");
      }
    }

    const shared = new Set<string>([...PLATFORM_SHARED_GUIDELINES, ...DINGTALK_SHARED_GUIDELINES]);
    const owners = new Map<string, string[]>();
    for (const name of PLATFORM_CAPABILITY_NAMES) {
      for (const guideline of new Set(PLATFORM_CAPABILITIES[name].guidelines)) {
        owners.set(guideline, [...(owners.get(guideline) ?? []), name]);
      }
    }

    for (const [guideline, names] of owners) {
      if (names.length === 1) continue;
      expect(shared.has(guideline), `${names.join(", ")}: ${guideline}`).toBe(true);
    }
    for (const guideline of shared) {
      expect(owners.get(guideline)?.length ?? 0, guideline).toBeGreaterThan(1);
    }
  });

  it("顶层 action 只有 search 与 call，扁平字段全部消失", () => {
    const parameters = piWorkCallTool.parameters as SchemaNode;
    const action = parameters.properties?.action;
    const literals = (action?.anyOf ?? []).map((member) => member.const);
    expect(literals).toEqual(["search", "call"]);
    expect(Object.keys(parameters.properties ?? {}).sort()).toEqual(["action", "arguments", "limit", "name", "query"]);
    for (const name of PLATFORM_CAPABILITY_NAMES) expect(action?.description).not.toContain(name);
  });

  it("检索词只用于召回，不进工具描述", () => {
    const keywordOnly = PLATFORM_CAPABILITY_NAMES.flatMap((name) => PLATFORM_CAPABILITIES[name].keywords).filter(
      (keyword) => keyword === "jobs" || keyword === "executions",
    );
    expect(keywordOnly.length).toBeGreaterThan(0);
    for (const keyword of keywordOnly) expect(piWorkCallTool.description.toLowerCase()).not.toContain(keyword);
  });

  it("能力经由注册表执行", async () => {
    const result = await runPiWorkCall({ action: "call", name: "list_active_sessions", arguments: {} });
    expect(result.details).toMatchObject({ capability: "list_active_sessions" });
    expect(result.content[0].text.length).toBeGreaterThan(0);
  });

  it("change_scheduled_task 一次调用就把 kind 与字段交给 scheduler.applyChange", async () => {
    const applyChange = vi.fn<SchedulerCapability["applyChange"]>(async (kind, _payload, sessionId) => ({
      kind,
      task: { id: "t1", name: "喝水提醒" } as ScheduledTask,
      runId: null,
      source: `agent:${sessionId}`,
      summary: "【定时任务 · 修改】",
      cronText: null,
      nextRunAt: null,
      nextRunText: null,
    }));

    const result = await runPiWorkCall(
      {
        action: "call",
        name: "change_scheduled_task",
        arguments: { kind: "update", taskId: "t1", enabled: false, clearFields: ["model"] },
      },
      { applyChange } as unknown as SchedulerCapability,
      { sessionId: "s9" },
    );

    expect(applyChange).toHaveBeenCalledWith(
      "update",
      { id: "t1", enabled: false, provider: null, modelId: null },
      "s9",
    );
    expect(result.details).toMatchObject({ capability: "change_scheduled_task", kind: "update", source: "agent:s9" });
    expect(result.content[0].text).toContain("不需要二次确认");
  });

  it("change_scheduled_task 的建任务参数只有任务字段，没有任何票据字段", async () => {
    const applyChange = vi.fn<SchedulerCapability["applyChange"]>(async (kind, _payload, sessionId) => ({
      kind,
      task: { id: "t1" } as ScheduledTask,
      runId: null,
      source: `agent:${sessionId}`,
      summary: "【定时任务 · 新建】",
      cronText: null,
      nextRunAt: null,
      nextRunText: null,
    }));

    await runPiWorkCall(
      {
        action: "call",
        name: "change_scheduled_task",
        arguments: { kind: "create", name: "喝水提醒", cron: "0 9 * * *", cwd: "/tmp", prompt: "提醒我喝水" },
      },
      { applyChange } as unknown as SchedulerCapability,
      { sessionId: "s9" },
    );

    const [, payload] = applyChange.mock.calls[0];
    expect(Object.keys(payload as Record<string, unknown>).sort()).toEqual([
      "cron",
      "cwd",
      "enabled",
      "maxLifetimeMs",
      "modelId",
      "name",
      "notification",
      "prompt",
      "provider",
      "sandboxPolicy",
      "thinkingLevel",
      "timezone",
      "toolNames",
    ]);
  });
});
