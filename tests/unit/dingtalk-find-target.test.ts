import { describe, expect, it, vi } from "vitest";
import { schedulerCapability } from "@/lib/server/scheduler/capability";
import { channelActionDeps } from "@/lib/server/self-tools/channel-actions";
import {
  DINGTALK_SHARED_GUIDELINES,
  dingtalkConversationInfoArgv,
  dingtalkGroupMembersArgv,
  findDingtalkGroupArgv,
  findDingtalkPersonArgv,
  findDingtalkTarget,
  FIND_DINGTALK_TARGET_GUIDELINES,
  type DingtalkActionDeps,
} from "@/lib/server/self-tools/dingtalk-actions";
import { piWorkTools, runPiWorkTool } from "@/lib/server/self-tools/pi-work-tools";
import { DWS_AUTH_STATUS_ARGV, DWS_VERSION_ARGV } from "@/lib/server/dingtalk/status";
import { PLATFORM_CAPABILITIES } from "@/lib/server/self-tools/platform-capabilities";
import type { DingTalkDwsOutput } from "@/lib/shared/dingtalk-auth";

function ok(stdout: unknown): DingTalkDwsOutput {
  return { exitCode: 0, stdout: JSON.stringify(stdout), stderr: "", notFound: false };
}

const SIGNED_IN = ok({ authenticated: true, token_valid: true, refresh_token_valid: true });

type Route = (argv: readonly string[]) => DingTalkDwsOutput | undefined;

function deps(route: Route) {
  const runDws = vi.fn(async (argv: readonly string[]) => route(argv) ?? ok({}));
  return { deps: { runDws } as DingtalkActionDeps, runDws };
}

function isAuth(argv: readonly string[]): boolean {
  return argv[0] === "auth";
}

function isBusinessCall(calls: [readonly string[]][]): boolean {
  return calls.some(([argv]) => !isAuth(argv) && argv[0] !== "--version");
}

const PEOPLE = {
  result: [
    { name: "张三", userId: "u1", openDingTalkId: "od1" },
    { name: "张三丰", userId: "u2", openDingTalkId: "od2" },
  ],
};

const GROUPS = {
  result: [
    { title: "项目冲刺", openConversationId: "cidA" },
    { title: "项目冲刺二群", openConversationId: "cidB" },
  ],
};

const CONVERSATION = { result: { title: "项目冲刺", conversationType: "group", memberCount: 3 } };

const MEMBERS = {
  result: {
    list: [
      { memberEmpName: "张三", openDingtalkId: "od1", userId: "u1" },
      { memberEmpName: "李四", openDingtalkId: "od2" },
    ],
    hasMore: true,
    nextCursor: "c2",
  },
};

describe("找到目标时拼出的 dws 命令", () => {
  it("找人走 contact user search，带 -f json", () => {
    expect(findDingtalkPersonArgv("张三")).toEqual(["contact", "user", "search", "--query", "张三", "-f", "json"]);
  });

  it("找群走 chat search，limit 是数量上限", () => {
    expect(findDingtalkGroupArgv("项目冲刺", 20)).toEqual([
      "chat",
      "search",
      "--query",
      "项目冲刺",
      "--limit",
      "20",
      "-f",
      "json",
    ]);
  });

  it("看会话资料与成员分别是 conversation-info 与 group members", () => {
    expect(dingtalkConversationInfoArgv("cidA")).toEqual([
      "chat",
      "conversation-info",
      "--conversation-id",
      "cidA",
      "-f",
      "json",
    ]);
    expect(dingtalkGroupMembersArgv("cidA", "")).toEqual(["chat", "group", "members", "--id", "cidA", "-f", "json"]);
    expect(dingtalkGroupMembersArgv("cidA", "c2")).toEqual([
      "chat",
      "group",
      "members",
      "--id",
      "cidA",
      "--cursor",
      "c2",
      "-f",
      "json",
    ]);
  });
});

describe("find_dingtalk_target 找人", () => {
  it("返回候选人、他们的 userId 与 openDingTalkId，并要求把多候选摆给用户", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(PEOPLE)));
    const { content, details } = await findDingtalkTarget({ target: "person", query: "张三" }, d);

    expect(runDws).toHaveBeenCalledWith(["contact", "user", "search", "--query", "张三", "-f", "json"]);
    expect(details.people).toEqual([
      { name: "张三", userId: "u1", openDingTalkId: "od1" },
      { name: "张三丰", userId: "u2", openDingTalkId: "od2" },
    ]);
    expect(content[0].text).toContain("1. name=张三 userId=u1 openDingTalkId=od1");
    expect(content[0].text).toContain("let them choose");
  });

  it("唯一命中时不啰嗦地让用户挑", async () => {
    const { deps: d } = deps((argv) =>
      isAuth(argv) ? SIGNED_IN : ok({ result: [{ name: "张三", userId: "u1", openDingTalkId: "od1" }] }),
    );
    const { content, details } = await findDingtalkTarget({ target: "person", query: "张三" }, d);

    expect(details.people).toHaveLength(1);
    expect(content[0].text).toContain("name=张三");
    expect(content[0].text).not.toContain("let them choose");
  });

  it("没人叫这个名字时直说没找到", async () => {
    const { deps: d } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok({ result: [] })));
    const { content, details } = await findDingtalkTarget({ target: "person", query: "王小虎" }, d);

    expect(details.people).toEqual([]);
    expect(content[0].text).toBe('No DingTalk contact matches "王小虎".');
  });
});

describe("find_dingtalk_target 找群", () => {
  it("返回候选群与会话 id", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(GROUPS)));
    const { content, details } = await findDingtalkTarget({ target: "group", query: "项目冲刺", limit: 5 }, d);

    expect(runDws).toHaveBeenCalledWith(["chat", "search", "--query", "项目冲刺", "--limit", "5", "-f", "json"]);
    expect(details.groups).toEqual([
      { openConversationId: "cidA", name: "项目冲刺" },
      { openConversationId: "cidB", name: "项目冲刺二群" },
    ]);
    expect(content[0].text).toContain("openConversationId=cidA");
    expect(content[0].text).toContain("let them choose");
  });

  it("把 limit 收在 1 到 50 之间", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(GROUPS)));
    await findDingtalkTarget({ target: "group", query: "项目冲刺", limit: 500 }, d);
    expect(runDws).toHaveBeenCalledWith(["chat", "search", "--query", "项目冲刺", "--limit", "50", "-f", "json"]);
  });
});

describe("find_dingtalk_target 看会话与成员", () => {
  it("拿到会话 id 时读会话资料与成员，并给出下一页游标", async () => {
    const { deps: d, runDws } = deps((argv) => {
      if (isAuth(argv)) return SIGNED_IN;
      if (argv[0] === "chat" && argv[1] === "conversation-info") return ok(CONVERSATION);
      return ok(MEMBERS);
    });
    const { content, details } = await findDingtalkTarget({ target: "conversation", query: "cidA" }, d);

    expect(runDws.mock.calls.map(([argv]) => argv)).toEqual([
      [...DWS_AUTH_STATUS_ARGV],
      [...DWS_VERSION_ARGV],
      dingtalkConversationInfoArgv("cidA"),
      dingtalkGroupMembersArgv("cidA", ""),
    ]);
    expect(details.conversation).toMatchObject({
      openConversationId: "cidA",
      name: "项目冲刺",
      type: "group",
      memberCount: 3,
      hasMore: true,
      nextCursor: "c2",
    });
    expect(details.conversation?.members).toEqual([
      { name: "张三", openDingTalkId: "od1", userId: "u1" },
      { name: "李四", openDingTalkId: "od2", userId: null },
    ]);
    expect(content[0].text).toContain("members: 3 in total, 2 listed");
    expect(content[0].text).toContain('cursor="c2"');
  });

  it("给群名时先解析成唯一的会话 id 再读", async () => {
    const { deps: d, runDws } = deps((argv) => {
      if (isAuth(argv)) return SIGNED_IN;
      if (argv[0] === "chat" && argv[1] === "search")
        return ok({ result: [{ title: "项目冲刺", openConversationId: "cidA" }] });
      if (argv[0] === "chat" && argv[1] === "conversation-info") return ok(CONVERSATION);
      return ok(MEMBERS);
    });
    const { details } = await findDingtalkTarget({ target: "conversation", query: "项目冲刺" }, d);

    const calls = runDws.mock.calls.map(([argv]) => argv.join(" "));
    expect(calls).toContain("chat search --query 项目冲刺 --limit 20 -f json");
    expect(calls).toContain("chat conversation-info --conversation-id cidA -f json");
    expect(details.conversation?.openConversationId).toBe("cidA");
  });

  it("群名命中多个时停下让用户选，不去读任何会话", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(GROUPS)));
    const { content, details } = await findDingtalkTarget({ target: "conversation", query: "项目冲刺" }, d);

    expect(details.groups).toHaveLength(2);
    expect(runDws.mock.calls.map(([argv]) => argv.join(" ")).some((line) => line.includes("conversation-info"))).toBe(
      false,
    );
    expect(content[0].text).toContain("let them choose");
  });
});

describe("dws 的错误原文原样交给模型", () => {
  it("非零退出码时带退出码、命令与 stderr 原文", async () => {
    const { deps: d } = deps((argv) =>
      isAuth(argv)
        ? SIGNED_IN
        : {
            exitCode: 3,
            stdout: "",
            stderr: 'unknown flag: --query\ncategory: validation\nhint: dws chat search --query "x"',
            notFound: false,
          },
    );
    const { content, details } = await findDingtalkTarget({ target: "group", query: "项目冲刺" }, d);

    expect(details.error).toBe("dws_failed");
    expect(details.dws).toMatchObject({ exitCode: 3 });
    expect(details.dws?.stderr).toContain("unknown flag: --query");
    expect(content[0].text).toContain("Error [dws_failed]: dws exited with 3");
    expect(content[0].text).toContain("unknown flag: --query");
    expect(content[0].text).toContain("dws chat search --query 项目冲刺 --limit 20 -f json");
    expect(content[0].text).not.toContain("操作失败");
  });

  it("-f json 输出不是 JSON 时把 stdout 原文带出来", async () => {
    const { deps: d } = deps((argv) =>
      isAuth(argv) ? SIGNED_IN : { exitCode: 0, stdout: "id  name\nu1  张三", stderr: "", notFound: false },
    );
    const { content, details } = await findDingtalkTarget({ target: "person", query: "张三" }, d);

    expect(details.error).toBe("dws_unparsable");
    expect(content[0].text).toContain("id  name");
  });
});

describe("未登录与未安装都不是裸错误", () => {
  it("未登录时指向钉钉连接主视图，且不再发业务命令", async () => {
    const { deps: d, runDws } = deps((argv) =>
      isAuth(argv) ? ok({ authenticated: false, token_valid: false }) : undefined,
    );
    const { content, details } = await findDingtalkTarget({ target: "person", query: "张三" }, d);

    expect(details.error).toBe("dingtalk_not_signed_in");
    expect(content[0].text).toContain("DingTalk is not signed in");
    expect(content[0].text).toContain("DingTalk connections main view");
    expect(isBusinessCall(runDws.mock.calls)).toBe(false);
  });

  it("登录态读不出来时把 dws 的原话带出来", async () => {
    const { deps: d } = deps((argv) =>
      isAuth(argv) ? { exitCode: 2, stdout: "", stderr: "profile lock held", notFound: false } : undefined,
    );
    const { content, details } = await findDingtalkTarget({ target: "person", query: "张三" }, d);

    expect(details.error).toBe("dws_failed");
    expect(content[0].text).toContain("profile lock held");
  });

  it("dws 不在 PATH 上时说清楚没装", async () => {
    const { deps: d } = deps(() => ({ exitCode: null, stdout: "", stderr: "", notFound: true }));
    const { content, details } = await findDingtalkTarget({ target: "person", query: "张三" }, d);

    expect(details.error).toBe("dws_not_installed");
    expect(content[0].text).toContain("dws is not installed");
  });
});

describe("参数校验", () => {
  it("目标类型只接受 person、group、conversation", async () => {
    const { deps: d, runDws } = deps(() => SIGNED_IN);
    const { content, details } = await findDingtalkTarget({ target: "bot", query: "张三" }, d);

    expect(details.error).toBe("validation");
    expect(content[0].text).toContain("person, group, conversation");
    expect(runDws).not.toHaveBeenCalled();
  });

  it("查询词不能为空", async () => {
    const { deps: d, runDws } = deps(() => SIGNED_IN);
    const { details } = await findDingtalkTarget({ target: "person", query: "   " }, d);

    expect(details.error).toBe("validation");
    expect(runDws).not.toHaveBeenCalled();
  });
});

describe("注册表里的 find_dingtalk_target", () => {
  it("被 pi_work_find_dingtalk_target 分发到，并注入假调用器", async () => {
    const { deps: d } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(PEOPLE)));
    const result = await runPiWorkTool(
      "find_dingtalk_target",
      { target: "person", query: "张三" },
      { scheduler: schedulerCapability, turn: { sessionId: "" }, channels: channelActionDeps, dingtalk: d },
    );

    expect(result.details).toMatchObject({ capability: "find_dingtalk_target", target: "person" });
    expect(result.content[0].text).toContain("userId=u1");
  });

  it("工具描述带上供 tool_search 命中的中文关键词", () => {
    const tool = piWorkTools.find((candidate) => candidate.name === "pi_work_find_dingtalk_target");
    expect(tool?.exposure).toBe("deferred");
    for (const keyword of ["钉钉", "找人", "找群"]) expect(tool?.description).toContain(keyword);
  });

  it("纪律覆盖：只用能力不用 bash、不支持的能力明说不支持、多候选问人、会话没开能力直说", () => {
    const guidelines = FIND_DINGTALK_TARGET_GUIDELINES.join("\n").toLowerCase();
    expect(guidelines).toContain("never build `dws` commands in bash");
    expect(guidelines).toContain("are not supported in this release");
    expect(guidelines).toContain("ding reminders and ai cards");
    expect(guidelines).toContain("let the user choose");
    expect(guidelines).toContain("no dingtalk ability");
    expect(PLATFORM_CAPABILITIES.find_dingtalk_target.guidelines).toBe(FIND_DINGTALK_TARGET_GUIDELINES);
    for (const name of ["find_dingtalk_target", "read_dingtalk_messages", "send_dingtalk_message"] as const) {
      for (const guideline of DINGTALK_SHARED_GUIDELINES) {
        expect(PLATFORM_CAPABILITIES[name].guidelines, name).toContain(guideline);
      }
    }
  });
});
