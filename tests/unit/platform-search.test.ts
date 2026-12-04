import { describe, expect, it } from "vitest";
import { runPiWorkCall } from "@/lib/server/self-tools/pi-work-call";
import {
  PLATFORM_CAPABILITIES,
  PLATFORM_CAPABILITY_NAMES,
  type PlatformSearchDetails,
} from "@/lib/server/self-tools/platform-capabilities";

async function search(query?: string, limit?: number) {
  const result = await runPiWorkCall({ action: "search", query, limit });
  return { text: result.content.map((part) => part.text).join("\n"), details: result.details as PlatformSearchDetails };
}

const names = (details: PlatformSearchDetails) => details.matches.map((match) => match.name);

describe("search 动作检索平台能力", () => {
  it("空 query 返回全部能力的摘要清单，不带参数 schema", async () => {
    const { text, details } = await search();
    expect(names(details)).toEqual(PLATFORM_CAPABILITY_NAMES);
    expect(details.query).toBe("");
    for (const name of PLATFORM_CAPABILITY_NAMES) expect(text).toContain(name);
    for (const name of PLATFORM_CAPABILITY_NAMES) expect(text).toContain(PLATFORM_CAPABILITIES[name].summary);
    expect(text).not.toContain("additionalProperties");
  });

  it("空 query 不受 limit 约束，所有能力都在清单里", async () => {
    const { details } = await search(undefined, 2);
    expect(names(details)).toEqual(PLATFORM_CAPABILITY_NAMES);
  });

  it("命中名字时排在最前，正文带该能力的参数 schema 与全部纪律", async () => {
    const { text, details } = await search("send_wechat_message");
    expect(names(details)[0]).toBe("send_wechat_message");
    expect(text).toContain("additionalProperties");
    expect(text).toContain("maxLength");
    for (const guideline of PLATFORM_CAPABILITIES.send_wechat_message.guidelines) expect(text).toContain(guideline);
    expect(text).toContain("call");
    expect(text).toContain("arguments");
  });

  it("命中摘要", async () => {
    const { details } = await search("snapshot");
    expect(names(details)).toEqual(["get_session_info"]);
  });

  it("命中检索词，但检索词不进工具描述", async () => {
    const { details } = await search("jobs");
    expect(names(details)).toEqual(["list_scheduled_tasks"]);
    expect(PLATFORM_CAPABILITIES.list_scheduled_tasks.keywords).toContain("jobs");
  });

  it("大小写无关，按空白与标点切词，中文整串匹配", async () => {
    expect(names((await search("SEND_WECHAT_MESSAGE")).details)).toContain("send_wechat_message");
    expect(names((await search("scheduled-task")).details)).toContain("propose_scheduled_task_change");
    expect(names((await search("发微信")).details)).toContain("send_wechat_message");
  });

  it("中文词命中对应能力的中文检索词", async () => {
    const messaging = names((await search("发微信")).details);
    expect(messaging[0]).toBe("send_wechat_message");
    expect(messaging).not.toContain("list_recent_sessions");

    const scheduled = names((await search("定时任务", 20)).details);
    expect(scheduled).toContain("list_scheduled_tasks");
    expect(scheduled).toContain("propose_scheduled_task_change");
    expect(scheduled).not.toContain("send_wechat_message");

    const sessions = names((await search("会话", 20)).details);
    expect(sessions).toContain("list_recent_sessions");
    expect(sessions).toContain("get_session_info");
  });

  it("名字命中排在其余命中之前", async () => {
    const { details } = await search("channels");
    expect(names(details)[0]).toBe("list_channels");
    expect(names(details)).toContain("send_wechat_message");
  });

  it("摘要命中排在其余命中之前", async () => {
    const { details } = await search("recipient");
    expect(names(details)[0]).toBe("send_wechat_message");
    const restHits = names(details).slice(1);
    expect(restHits).toContain("list_channels");
    expect(restHits).not.toContain("send_wechat_message");
  });

  it("零命中时明确说没有匹配，并列出已有能力", async () => {
    const { text, details } = await search("kubernetes");
    expect(details.matches).toEqual([]);
    expect(details.query).toBe("kubernetes");
    expect(text).toContain("No platform capability matches");
    for (const name of PLATFORM_CAPABILITY_NAMES) expect(text).toContain(name);
  });

  it("limit 默认 5，被截断时说明还有多少未显示", async () => {
    const { text, details } = await search("scheduled task");
    expect(details.matches).toHaveLength(5);
    const total = PLATFORM_CAPABILITY_NAMES.filter((name) => /scheduled|task/.test(name)).length;
    expect(total).toBeGreaterThan(5);
    expect(text).toContain(`${total - 5} more`);
  });

  it("显式 limit 生效", async () => {
    const { details } = await search("scheduled task", 2);
    expect(details.matches).toHaveLength(2);
  });

  it("details 只带检索词与命中项的名字和摘要", async () => {
    const { details } = await search("snapshot");
    expect(Object.keys(details).sort()).toEqual(["action", "matches", "query"]);
    expect(details.action).toBe("search");
    expect(details.query).toBe("snapshot");
    for (const match of details.matches) expect(Object.keys(match).sort()).toEqual(["name", "summary"]);
    expect(JSON.stringify(details)).not.toContain("additionalProperties");
  });
});
