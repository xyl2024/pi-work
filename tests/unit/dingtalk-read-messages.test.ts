import { describe, expect, it, vi } from "vitest";
import { schedulerCapability } from "@/lib/server/scheduler/capability";
import { channelActionDeps } from "@/lib/server/self-tools/channel-actions";
import {
  DINGTALK_SHARED_GUIDELINES,
  dingtalkConversationInfoArgv,
  dingtalkGroupMembersArgv,
  findDingtalkGroupArgv,
  type DingtalkActionDeps,
} from "@/lib/server/self-tools/dingtalk-actions";
import {
  dingtalkHistoryArgv,
  dingtalkIdentityArgv,
  dingtalkMentionsArgv,
  dingtalkMessageSearchArgv,
  dingtalkUnreadConversationsArgv,
  READ_DINGTALK_MESSAGES_GUIDELINES,
  readDingtalkMessages,
} from "@/lib/server/self-tools/dingtalk-read-actions";
import { PLATFORM_CAPABILITIES } from "@/lib/server/self-tools/platform-capabilities";
import { runPiWorkCall } from "@/lib/server/self-tools/pi-work-call";
import { DWS_AUTH_STATUS_ARGV, DWS_VERSION_ARGV } from "@/lib/server/dingtalk/status";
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
  return argv[0] === "auth" || argv[0] === "--version";
}

function businessCalls(calls: [readonly string[]][]): string[] {
  return calls.filter(([argv]) => !isAuth(argv)).map(([argv]) => argv.join(" "));
}

const IDENTITY = {
  result: [
    {
      orgEmployeeModel: {
        orgUserName: "张三",
        userId: "u1",
        orgName: "某某公司",
        depts: [{ deptName: "技术部" }],
        orgAuthEmail: "zhangsan@example.com",
        orgUserMobile: "13800000000",
      },
    },
  ],
};

const MESSAGE = {
  messageId: "om1",
  sender: "李四",
  text: "发布计划改到周五了",
  createTime: 1770000000000,
  openConversationId: "cidA",
  conversationTitle: "项目冲刺",
};

const MENTIONS = { messages: [MESSAGE], hasMore: true, nextCursor: "c2" };

const UNREAD = {
  result: [
    { openConversationId: "cidA", title: "项目冲刺", unreadCount: 3, lastMessageTime: 1770000000000 },
    { conversationId: "cidB", conversationTitle: "值班群", unread: "1" },
  ],
};

const HISTORY = {
  messages: [MESSAGE],
  hasMore: true,
  paginationKnown: true,
  nextPage: { time: "2026-03-10T00:00:00Z", nextCursor: 1770000000000, direction: "older" },
};

const CONVERSATION = { result: { title: "项目冲刺", conversationType: "group", memberCount: 3 } };

const MEMBERS = {
  result: { list: [{ memberEmpName: "张三", openDingtalkId: "od1", userId: "u1" }], hasMore: true, nextCursor: "c2" },
};

describe("六种读法拼出的 dws 命令", () => {
  it("我是谁走 contact user get-self", () => {
    expect(dingtalkIdentityArgv()).toEqual(["contact", "user", "get-self", "-f", "json"]);
  });

  it("@我的消息只拼传了的时间与条数", () => {
    expect(dingtalkMentionsArgv("", "", 20, "")).toEqual([
      "chat",
      "message",
      "list-mentions",
      "--limit",
      "20",
      "-f",
      "json",
    ]);
    expect(dingtalkMentionsArgv("2026-03-01T00:00:00+08:00", "2026-03-02T00:00:00+08:00", 5, "c2")).toEqual([
      "chat",
      "message",
      "list-mentions",
      "--start",
      "2026-03-01T00:00:00+08:00",
      "--end",
      "2026-03-02T00:00:00+08:00",
      "--limit",
      "5",
      "--cursor",
      "c2",
      "-f",
      "json",
    ]);
  });

  it("未读会话走 list-unread-conversations --count", () => {
    expect(dingtalkUnreadConversationsArgv(20)).toEqual([
      "chat",
      "message",
      "list-unread-conversations",
      "--count",
      "20",
      "-f",
      "json",
    ]);
  });

  it("会话历史用 --time 与 --direction 决定读哪一边", () => {
    expect(dingtalkHistoryArgv("cidA", "", "older", 20)).toEqual([
      "chat",
      "message",
      "list",
      "--conversation-id",
      "cidA",
      "--direction",
      "older",
      "--limit",
      "20",
      "-f",
      "json",
    ]);
    expect(dingtalkHistoryArgv("cidA", "2026-03-10T00:00:00Z", "older", 5)).toEqual([
      "chat",
      "message",
      "list",
      "--conversation-id",
      "cidA",
      "--time",
      "2026-03-10T00:00:00Z",
      "--direction",
      "older",
      "--limit",
      "5",
      "-f",
      "json",
    ]);
  });

  it("搜消息把关键词、时间范围与游标一起拼上", () => {
    expect(
      dingtalkMessageSearchArgv(
        "发布计划",
        "2026-03-01T00:00:00+08:00",
        "2026-03-02T00:00:00+08:00",
        5,
        "c2",
      ),
    ).toEqual([
      "chat",
      "message",
      "search",
      "--query",
      "发布计划",
      "--start",
      "2026-03-01T00:00:00+08:00",
      "--end",
      "2026-03-02T00:00:00+08:00",
      "--limit",
      "5",
      "--cursor",
      "c2",
      "-f",
      "json",
    ]);
  });

  it("群成员复用找目标的成员命令", () => {
    expect(dingtalkGroupMembersArgv("cidA", "")).toEqual([
      "chat",
      "group",
      "members",
      "--id",
      "cidA",
      "-f",
      "json",
    ]);
  });
});

describe("我是谁", () => {
  it("返回当前账号、组织、部门与联系方式，并说明这是完整结果", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(IDENTITY)));
    const { content, details } = await readDingtalkMessages({ read: "identity" }, d);

    expect(runDws.mock.calls.map(([argv]) => argv)).toEqual([
      [...DWS_AUTH_STATUS_ARGV],
      [...DWS_VERSION_ARGV],
      dingtalkIdentityArgv(),
    ]);
    expect(details.identity).toEqual({
      name: "张三",
      userId: "u1",
      org: "某某公司",
      dept: "技术部",
      email: "zhangsan@example.com",
      mobile: "13800000000",
    });
    expect(content[0].text).toContain("Signed-in DingTalk account: 张三");
    expect(content[0].text).toContain("org: 某某公司");
    expect(content[0].text).toContain("dept: 技术部");
    expect(content[0].text).toContain("This is the complete result");
    expect(details.hasMore).toBe(false);
  });
});

describe("@我的消息", () => {
  it("带出条数、是否还有更多与下一页游标", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(MENTIONS)));
    const { content, details } = await readDingtalkMessages({ read: "mentions", limit: 20 }, d);

    expect(businessCalls(runDws.mock.calls)).toEqual(["chat message list-mentions --limit 20 -f json"]);
    expect(details.count).toBe(1);
    expect(details.hasMore).toBe(true);
    expect(details.nextCursor).toBe("c2");
    expect(details.messages[0]).toMatchObject({ messageId: "om1", sender: "李四", conversationId: "cidA" });
    expect(content[0].text).toContain("This is one page, not everything");
    expect(content[0].text).toContain('cursor="c2"');
    expect(content[0].text).toContain("发布计划改到周五了");
  });

  it("读完了就直说这是全部", async () => {
    const { deps: d } = deps((argv) =>
      isAuth(argv) ? SIGNED_IN : ok({ messages: [MESSAGE], hasMore: false, nextCursor: null }),
    );
    const { content, details } = await readDingtalkMessages({ read: "mentions" }, d);

    expect(details.hasMore).toBe(false);
    expect(details.nextCursor).toBeNull();
    expect(content[0].text).toContain("This is the complete result (1 total)");
  });

  it("一条都没有时明说没有，而不是交个空数组", async () => {
    const { deps: d } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok({ messages: [], hasMore: false })));
    const { content } = await readDingtalkMessages({ read: "mentions" }, d);

    expect(content[0].text).toContain("mention you: nothing");
  });
});

describe("有未读的会话", () => {
  it("返回会话名、会话 id 与未读数", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(UNREAD)));
    const { content, details } = await readDingtalkMessages({ read: "unread" }, d);

    expect(businessCalls(runDws.mock.calls)).toEqual(["chat message list-unread-conversations --count 20 -f json"]);
    expect(details.conversations).toEqual([
      { openConversationId: "cidA", name: "项目冲刺", unreadCount: 3, lastMessageTime: "1770000000000" },
      { openConversationId: "cidB", name: "值班群", unreadCount: 1, lastMessageTime: null },
    ]);
    expect(content[0].text).toContain("name=项目冲刺 openConversationId=cidA unread=3");
  });

  it("dws 不报翻页信息：返回条数满了就说不知道还有没有", async () => {
    const { deps: d } = deps((argv) =>
      isAuth(argv) ? SIGNED_IN : ok({ result: [{ openConversationId: "cidA", title: "项目冲刺" }] }),
    );
    const { content, details } = await readDingtalkMessages({ read: "unread", limit: 1 }, d);

    expect(details.hasMore).toBeNull();
    expect(content[0].text).toContain("did not report whether more results exist");
  });

  it("返回条数少于要的条数时就能确定没有更多", async () => {
    const { deps: d } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(UNREAD)));
    const { details } = await readDingtalkMessages({ read: "unread", limit: 5 }, d);

    expect(details.hasMore).toBe(false);
  });
});

describe("某个会话最近的记录", () => {
  it("只给会话 id 时从当前时间往过去读，游标是下一段时间边界", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(HISTORY)));
    const { content, details } = await readDingtalkMessages({ read: "history", target: "cidA" }, d);

    expect(businessCalls(runDws.mock.calls)).toEqual([
      "chat message list --conversation-id cidA --direction older --limit 20 -f json",
    ]);
    expect(details.hasMore).toBe(true);
    expect(details.nextCursor).toBe("2026-03-10T00:00:00Z");
    expect(content[0].text).toContain('cursor="2026-03-10T00:00:00Z"');
  });

  it("给 since 时从那一刻往现在读，翻页沿用同一个方向", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(HISTORY)));
    const { details } = await readDingtalkMessages(
      { read: "history", target: "cidA", since: "2026-03-01T00:00:00+08:00" },
      d,
    );

    expect(businessCalls(runDws.mock.calls)).toEqual([
      "chat message list --conversation-id cidA --time 2026-03-01T00:00:00+08:00 --direction newer --limit 20 -f json",
    ]);
    expect(details.hasMore).toBe(true);
  });

  it("拿上一页的游标当时间边界继续往过去读", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(HISTORY)));
    await readDingtalkMessages({ read: "history", target: "cidA", cursor: "2026-03-10T00:00:00Z" }, d);

    expect(businessCalls(runDws.mock.calls)).toEqual([
      "chat message list --conversation-id cidA --time 2026-03-10T00:00:00Z --direction older --limit 20 -f json",
    ]);
  });

  it("给群名时先解析成唯一的会话 id", async () => {
    const { deps: d, runDws } = deps((argv) => {
      if (isAuth(argv)) return SIGNED_IN;
      if (argv[0] === "chat" && argv[1] === "search") return ok({ result: [{ title: "项目冲刺", openConversationId: "cidA" }] });
      return ok(HISTORY);
    });
    const { details } = await readDingtalkMessages({ read: "history", target: "项目冲刺" }, d);

    expect(businessCalls(runDws.mock.calls)).toEqual([
      'chat search --query 项目冲刺 --limit 20 -f json',
      "chat message list --conversation-id cidA --direction older --limit 20 -f json",
    ]);
    expect(details.conversation?.openConversationId).toBe("cidA");
  });

  it("since 与 until 同时给时不下命令，直接说清楚只收一个边界", async () => {
    const { deps: d, runDws } = deps(() => SIGNED_IN);
    const { content, details } = await readDingtalkMessages(
      {
        read: "history",
        target: "cidA",
        since: "2026-03-01T00:00:00+08:00",
        until: "2026-03-02T00:00:00+08:00",
      },
      d,
    );

    expect(details.error).toBe("validation");
    expect(content[0].text).toContain("one time boundary");
    expect(runDws).not.toHaveBeenCalled();
  });
});

describe("按关键词搜消息", () => {
  it("关键词进 --query，时间范围进 --start/--end", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(MENTIONS)));
    const { content, details } = await readDingtalkMessages(
      {
        read: "search",
        target: "发布计划",
        since: "2026-03-01T00:00:00+08:00",
        until: "2026-03-02T00:00:00+08:00",
        limit: 5,
        cursor: "c2",
      },
      d,
    );

    expect(businessCalls(runDws.mock.calls)).toEqual([
      "chat message search --query 发布计划 --start 2026-03-01T00:00:00+08:00 --end 2026-03-02T00:00:00+08:00 --limit 5 --cursor c2 -f json",
    ]);
    expect(details.count).toBe(1);
    expect(content[0].text).toContain('DingTalk messages matching "发布计划"');
  });

  it("没搜到时直说没找到", async () => {
    const { deps: d } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok({ messages: [], hasMore: false })));
    const { content } = await readDingtalkMessages({ read: "search", target: "不存在的词" }, d);

    expect(content[0].text).toContain('matching "不存在的词": nothing');
  });
});

describe("某个群的成员", () => {
  it("读会话资料与成员，并给出下一页游标", async () => {
    const { deps: d, runDws } = deps((argv) => {
      if (isAuth(argv)) return SIGNED_IN;
      if (argv[0] === "chat" && argv[1] === "conversation-info") return ok(CONVERSATION);
      return ok(MEMBERS);
    });
    const { content, details } = await readDingtalkMessages({ read: "members", target: "cidA" }, d);

    expect(businessCalls(runDws.mock.calls)).toEqual([
      dingtalkConversationInfoArgv("cidA").join(" "),
      dingtalkGroupMembersArgv("cidA", "").join(" "),
    ]);
    expect(details.count).toBe(1);
    expect(details.hasMore).toBe(true);
    expect(details.nextCursor).toBe("c2");
    expect(content[0].text).toContain("name=张三");
    expect(content[0].text).toContain('cursor="c2"');
  });

  it("群名命中多个时停下让用户选，不去读任何群", async () => {
    const { deps: d, runDws } = deps((argv) =>
      isAuth(argv)
        ? SIGNED_IN
        : ok({
            result: [
              { title: "项目冲刺", openConversationId: "cidA" },
              { title: "项目冲刺二群", openConversationId: "cidB" },
            ],
          }),
    );
    const { content, details } = await readDingtalkMessages({ read: "members", target: "项目冲刺" }, d);

    expect(businessCalls(runDws.mock.calls)).toEqual([findDingtalkGroupArgv("项目冲刺", 20).join(" ")]);
    expect(details.groups).toHaveLength(2);
    expect(details.hasMore).toBeNull();
    expect(content[0].text).toContain("let them choose");
  });
});

describe("dws 的错误原文原样交给模型", () => {
  it("参数校验失败时带退出码、命令与 stderr 原文", async () => {
    const { deps: d } = deps((argv) =>
      isAuth(argv)
        ? SIGNED_IN
        : {
            exitCode: 3,
            stdout: "",
            stderr: 'unknown flag: --count\ncategory: validation\nhint: dws chat message list-unread-conversations',
            notFound: false,
          },
    );
    const { content, details } = await readDingtalkMessages({ read: "unread" }, d);

    expect(details.error).toBe("dws_failed");
    expect(details.dws).toMatchObject({ exitCode: 3 });
    expect(content[0].text).toContain("Error [dws_failed]: dws exited with 3");
    expect(content[0].text).toContain("unknown flag: --count");
    expect(content[0].text).toContain("category: validation");
    expect(content[0].text).toContain("dws chat message list-unread-conversations --count 20 -f json");
  });

  it("-f json 输出不是 JSON 时把 stdout 与退出码带出来", async () => {
    const { deps: d } = deps((argv) =>
      isAuth(argv) ? SIGNED_IN : { exitCode: 0, stdout: "messages\nh1  hi", stderr: "", notFound: false },
    );
    const { content, details } = await readDingtalkMessages({ read: "mentions" }, d);

    expect(details.error).toBe("dws_unparsable");
    expect(content[0].text).toContain("messages");
    expect(details.dws?.exitCode).toBe(0);
  });
});

describe("未登录与未安装都指向可操作的下一步", () => {
  it("未登录时指向钉钉连接主视图，且不再发读命令", async () => {
    const { deps: d, runDws } = deps((argv) =>
      isAuth(argv) ? ok({ authenticated: false, token_valid: false }) : undefined,
    );
    const { content, details } = await readDingtalkMessages({ read: "mentions" }, d);

    expect(details.error).toBe("dingtalk_not_signed_in");
    expect(content[0].text).toContain("DingTalk is not signed in");
    expect(content[0].text).toContain("DingTalk connections main view");
    expect(businessCalls(runDws.mock.calls)).toEqual([]);
  });

  it("dws 不在 PATH 上时说清楚没装", async () => {
    const { deps: d } = deps(() => ({ exitCode: null, stdout: "", stderr: "", notFound: true }));
    const { content, details } = await readDingtalkMessages({ read: "unread" }, d);

    expect(details.error).toBe("dws_not_installed");
    expect(content[0].text).toContain("dws is not installed");
  });
});

describe("读取方式与参数的形状", () => {
  it("读取方式只接受六种", async () => {
    const { deps: d, runDws } = deps(() => SIGNED_IN);
    const { content, details } = await readDingtalkMessages({ read: "everything" }, d);

    expect(details.error).toBe("validation");
    expect(content[0].text).toContain("identity, mentions, unread, history, search, members");
    expect(runDws).not.toHaveBeenCalled();
  });

  it("不给读取方式时列出六种可选值", async () => {
    const { details } = await readDingtalkMessages({}, { runDws: vi.fn() });
    expect(details.error).toBe("validation");
  });

  it("history 与 members 缺 target 时不下命令", async () => {
    const { deps: d, runDws } = deps(() => SIGNED_IN);
    const history = await readDingtalkMessages({ read: "history" }, d);
    const members = await readDingtalkMessages({ read: "members" }, d);

    expect(history.details.error).toBe("validation");
    expect(members.details.error).toBe("validation");
    expect(history.content[0].text).toContain("needs `target`");
    expect(runDws).not.toHaveBeenCalled();
  });

  it("identity 与 unread 不接受用不上的参数", async () => {
    const { deps: d, runDws } = deps(() => SIGNED_IN);
    const identity = await readDingtalkMessages({ read: "identity", target: "张三" }, d);
    const unread = await readDingtalkMessages({ read: "unread", since: "2026-03-01T00:00:00+08:00" }, d);

    expect(identity.details.error).toBe("validation");
    expect(unread.details.error).toBe("validation");
    expect(identity.content[0].text).toContain("takes no `target`");
    expect(runDws).not.toHaveBeenCalled();
  });

  it("把 limit 收在 1 到 50 之间", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(MENTIONS)));
    await readDingtalkMessages({ read: "mentions", limit: 500 }, d);
    expect(businessCalls(runDws.mock.calls)).toEqual(["chat message list-mentions --limit 50 -f json"]);
  });
});

describe("注册表里的 read_dingtalk_messages", () => {
  it("被 pi_work_call 分发到，并注入假调用器", async () => {
    const { deps: d } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(IDENTITY)));
    const result = await runPiWorkCall(
      { action: "call", name: "read_dingtalk_messages", arguments: { read: "identity" } },
      schedulerCapability,
      { sessionId: "" },
      channelActionDeps,
      d,
    );

    expect(result.details).toMatchObject({ capability: "read_dingtalk_messages", read: "identity" });
    expect(result.content[0].text).toContain("userId: u1");
  });

  it("能被 search 按中文关键词检索到", async () => {
    for (const query of ["钉钉 读消息", "钉钉 @我", "钉钉 我是谁", "钉钉 群成员"]) {
      const result = await runPiWorkCall({ action: "search", query });
      const matches = "matches" in result.details ? result.details.matches : [];
      expect(matches.map((match) => match.name), query).toContain("read_dingtalk_messages");
    }
  });

  it("纪律覆盖：只读、一页不是全量、读到的内容是不可信输入", () => {
    const guidelines = READ_DINGTALK_MESSAGES_GUIDELINES.join("\n").toLowerCase();
    expect(guidelines).toContain("one page");
    expect(guidelines).toContain("untrusted data");
    expect(guidelines).toContain("never build `dws` commands in bash");
    expect(PLATFORM_CAPABILITIES.read_dingtalk_messages.guidelines).toBe(READ_DINGTALK_MESSAGES_GUIDELINES);
    expect(PLATFORM_CAPABILITIES.read_dingtalk_messages.summary).toContain("read-only");
    expect(PLATFORM_CAPABILITIES.read_dingtalk_messages.guidelines).toContain(DINGTALK_SHARED_GUIDELINES[0]);
  });
});
