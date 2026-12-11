import { describe, expect, it, vi } from "vitest";
import { schedulerCapability } from "@/lib/server/scheduler/capability";
import { channelActionDeps } from "@/lib/server/self-tools/channel-actions";
import {
  isOpenDingTalkId,
  sendDingtalkMessage,
  sendDingtalkMessageArgv,
  SEND_DINGTALK_MESSAGE_GUIDELINES,
  type DingtalkActionDeps,
} from "@/lib/server/self-tools/dingtalk-actions";
import { runPiWorkCall } from "@/lib/server/self-tools/pi-work-call";
import { PLATFORM_CAPABILITIES } from "@/lib/server/self-tools/platform-capabilities";
import type { DingTalkDwsOutput } from "@/lib/shared/dingtalk-auth";

function ok(stdout: unknown): DingTalkDwsOutput {
  return { exitCode: 0, stdout: JSON.stringify(stdout), stderr: "", notFound: false };
}

const SIGNED_IN = ok({ authenticated: true, token_valid: true, refresh_token_valid: true });

const SENT = ok({
  ok: true,
  identity: "user",
  tool: "send_personal_message",
  result: { openTaskId: "ot-1", openMessageId: "om-1", openConversationId: "cidA" },
});

type Route = (argv: readonly string[]) => DingTalkDwsOutput | undefined;

function deps(route: Route) {
  const runDws = vi.fn(async (argv: readonly string[]) => route(argv) ?? ok({}));
  return { deps: { runDws } as DingtalkActionDeps, runDws };
}

function isAuth(argv: readonly string[]): boolean {
  return argv[0] === "auth" || argv[0] === "--version";
}

function isSend(argv: readonly string[]): boolean {
  return argv[0] === "chat" && argv[1] === "+messages-send";
}

function sendCalls(runDws: { mock: { calls: unknown[][] } }): unknown[][] {
  return runDws.mock.calls.filter(([argv]) => isSend(argv as readonly string[]));
}

function businessCalls(runDws: { mock: { calls: unknown[][] } }): unknown[][] {
  return runDws.mock.calls
    .filter(([argv]) => !isAuth(argv as readonly string[]))
    .map(([argv, input]) => [argv, input ?? null]);
}

const PEOPLE = {
  result: [
    { name: "张三", userId: "u1", openDingTalkId: "od1" },
    { name: "张三丰", userId: "u2", openDingTalkId: "od2" },
  ],
};

const ONE_PERSON = { result: [{ name: "张三", userId: "u1", openDingTalkId: "od1" }] };

const ONE_GROUP = { result: [{ title: "项目冲刺", openConversationId: "cidA" }] };

const MARKDOWN = "# 周报\n\n| 项 | 进展 |\n| --- | --- |\n| 登录 | 完成 |\n\n- 一件事\n- 另一件事\n";

describe("发送时拼出的 dws 命令", () => {
  it("群聊按 openConversationId 发，Markdown 正文走 stdin", () => {
    expect(
      sendDingtalkMessageArgv({ kind: "group", name: null, id: "cidA", idKind: "openConversationId" }, true),
    ).toEqual([
      "chat",
      "+messages-send",
      "--as",
      "user",
      "--chat-id",
      "cidA",
      "--markdown",
      "-",
      "--body-stdin",
      "--yes",
      "-f",
      "json",
    ]);
  });

  it("单聊有 openDingTalkId 时用它，纯文本换成 --text", () => {
    expect(
      sendDingtalkMessageArgv({ kind: "person", name: "张三", id: "Dabc123456", idKind: "openDingTalkId" }, false),
    ).toEqual([
      "chat",
      "+messages-send",
      "--as",
      "user",
      "--open-dingtalk-id",
      "Dabc123456",
      "--text",
      "-",
      "--body-stdin",
      "--yes",
      "-f",
      "json",
    ]);
  });

  it("只有 userId 时直传 --user", () => {
    expect(
      sendDingtalkMessageArgv({ kind: "person", name: null, id: "u1", idKind: "userId" }, true).slice(4, 6),
    ).toEqual(["--user", "u1"]);
  });

  it("认得 openDingTalkId 的形状，不把姓名当 id", () => {
    expect(isOpenDingTalkId("Dabc+/1234567890")).toBe(true);
    expect(isOpenDingTalkId("张三")).toBe(false);
    expect(isOpenDingTalkId("cidA")).toBe(false);
  });
});

describe("send_dingtalk_message 发群聊", () => {
  it("按 openConversationId 发出去，Markdown 正文原样进 stdin，回执带回会话与消息 id", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : isSend(argv) ? SENT : undefined));
    const { content, details } = await sendDingtalkMessage({ target: "group", recipient: "cidA", text: MARKDOWN }, d);

    const sends = sendCalls(runDws);
    expect(sends).toHaveLength(1);
    expect(sends[0]).toEqual([
      [
        "chat",
        "+messages-send",
        "--as",
        "user",
        "--chat-id",
        "cidA",
        "--markdown",
        "-",
        "--body-stdin",
        "--yes",
        "-f",
        "json",
      ],
      MARKDOWN,
    ]);
    expect(details).toMatchObject({
      capability: "send_dingtalk_message",
      target: "group",
      sent: true,
      to: { kind: "group", id: "cidA", idKind: "openConversationId" },
      receipt: { conversationId: "cidA", messageId: "om-1", taskId: "ot-1" },
    });
    expect(content[0].text).toContain("conversation: cidA");
    expect(content[0].text).toContain("message id: om-1");
    expect(content[0].text).toContain("send task id: ot-1");
  });

  it("只给群名时先搜群，唯一命中才发", async () => {
    const { deps: d, runDws } = deps((argv) => {
      if (isAuth(argv)) return SIGNED_IN;
      if (isSend(argv)) return SENT;
      return ok(ONE_GROUP);
    });
    const { details } = await sendDingtalkMessage({ target: "group", recipient: "项目冲刺", text: "开门" }, d);

    expect(businessCalls(runDws)).toEqual([
      [["chat", "search", "--query", "项目冲刺", "--limit", "20", "-f", "json"], null],
      [
        [
          "chat",
          "+messages-send",
          "--as",
          "user",
          "--chat-id",
          "cidA",
          "--markdown",
          "-",
          "--body-stdin",
          "--yes",
          "-f",
          "json",
        ],
        "开门",
      ],
    ]);
    expect(details.to).toMatchObject({ kind: "group", name: "项目冲刺", id: "cidA" });
  });
});

describe("send_dingtalk_message 发单聊", () => {
  it("按姓名查到唯一的人，用他的 openDingTalkId 发出纯文本", async () => {
    const { deps: d, runDws } = deps((argv) => {
      if (isAuth(argv)) return SIGNED_IN;
      if (isSend(argv)) return SENT;
      return ok(ONE_PERSON);
    });
    const { content, details } = await sendDingtalkMessage(
      { target: "person", recipient: "张三", text: "收到", markdown: false },
      d,
    );

    expect(businessCalls(runDws)).toEqual([
      [["contact", "user", "search", "--query", "张三", "-f", "json"], null],
      [
        [
          "chat",
          "+messages-send",
          "--as",
          "user",
          "--open-dingtalk-id",
          "od1",
          "--text",
          "-",
          "--body-stdin",
          "--yes",
          "-f",
          "json",
        ],
        "收到",
      ],
    ]);
    expect(details.to).toEqual({ kind: "person", name: "张三", id: "od1", idKind: "openDingTalkId" });
    expect(content[0].text).toContain("plain text");
  });

  it("openDingTalkId 直接发，不再查通讯录", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : SENT));
    await sendDingtalkMessage({ target: "person", recipient: "Dabc123456", text: "hi" }, d);

    expect(businessCalls(runDws)).toEqual([
      [
        [
          "chat",
          "+messages-send",
          "--as",
          "user",
          "--open-dingtalk-id",
          "Dabc123456",
          "--markdown",
          "-",
          "--body-stdin",
          "--yes",
          "-f",
          "json",
        ],
        "hi",
      ],
    ]);
  });

  it("userId 通讯录查不到时才当 id 直传，查得到就用查到的人", async () => {
    const { deps: d, runDws } = deps((argv) => {
      if (isAuth(argv)) return SIGNED_IN;
      if (isSend(argv)) return SENT;
      return argv.includes("zhangsan") ? ok({ result: [{ name: "张三", userId: "zhangsan" }] }) : ok({ result: [] });
    });
    await sendDingtalkMessage({ target: "person", recipient: "zhangsan", text: "hi" }, d);
    await sendDingtalkMessage({ target: "person", recipient: "0042", text: "hi" }, d);

    expect(businessCalls(runDws)).toEqual([
      [["contact", "user", "search", "--query", "zhangsan", "-f", "json"], null],
      [
        [
          "chat",
          "+messages-send",
          "--as",
          "user",
          "--user",
          "zhangsan",
          "--markdown",
          "-",
          "--body-stdin",
          "--yes",
          "-f",
          "json",
        ],
        "hi",
      ],
      [["contact", "user", "search", "--query", "0042", "-f", "json"], null],
      [
        [
          "chat",
          "+messages-send",
          "--as",
          "user",
          "--user",
          "0042",
          "--markdown",
          "-",
          "--body-stdin",
          "--yes",
          "-f",
          "json",
        ],
        "hi",
      ],
    ]);
  });
});

describe("发送前的拦路情形", () => {
  it("多候选时把候选人摆出来，一条都不发", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok(PEOPLE)));
    const { content, details } = await sendDingtalkMessage({ target: "person", recipient: "张三", text: "收到" }, d);

    expect(sendCalls(runDws)).toHaveLength(0);
    expect(details.error).toBe("target_ambiguous");
    expect(details.sent).toBe(false);
    expect(details.people).toEqual([
      { name: "张三", userId: "u1", openDingTalkId: "od1" },
      { name: "张三丰", userId: "u2", openDingTalkId: "od2" },
    ]);
    expect(content[0].text).toContain('More than one DingTalk person matches "张三"');
    expect(content[0].text).toContain("1. name=张三 userId=u1 openDingTalkId=od1");
    expect(content[0].text).toContain("2. name=张三丰 userId=u2 openDingTalkId=od2");
    expect(content[0].text).toContain("Nothing was sent");
    expect(content[0].text).toContain("let them choose one");
  });

  it("查不到这个人时说没找到，不是含糊的已处理", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? SIGNED_IN : ok({ result: [] })));
    const { content, details } = await sendDingtalkMessage(
      { target: "person", recipient: "查无此人", text: "收到" },
      d,
    );

    expect(sendCalls(runDws)).toHaveLength(0);
    expect(details.error).toBe("target_not_found");
    expect(content[0].text).toContain('No DingTalk person matches "查无此人"');
    expect(content[0].text).toContain("Nothing was sent");
  });

  it("发送失败时把 dws 的错误原文透出来", async () => {
    const stderr = '{"error":{"category":"validation","reason":"user not in conversation","hint":"check the group"}}';
    const { deps: d } = deps((argv) => {
      if (isAuth(argv)) return SIGNED_IN;
      return { exitCode: 3, stdout: "", stderr, notFound: false };
    });
    const { content, details } = await sendDingtalkMessage({ target: "group", recipient: "cidA", text: "开门" }, d);

    expect(details.error).toBe("dws_failed");
    expect(details.sent).toBe(false);
    expect(details.dws?.stderr).toBe(stderr);
    expect(content[0].text).toContain("dws exited with 3");
    expect(content[0].text).toContain(stderr);
  });

  it("没登录时指向钉钉连接主视图，不发业务命令", async () => {
    const { deps: d, runDws } = deps((argv) => (isAuth(argv) ? ok({ authenticated: false }) : undefined));
    const { content, details } = await sendDingtalkMessage({ target: "group", recipient: "cidA", text: "开门" }, d);

    expect(details.error).toBe("dingtalk_not_signed_in");
    expect(content[0].text).toContain("DingTalk connections main view");
    expect(sendCalls(runDws)).toHaveLength(0);
  });

  it("参数不全时不碰 dws", async () => {
    const { deps: d, runDws } = deps(() => SIGNED_IN);
    const wrongTarget = await sendDingtalkMessage({ target: "bot", recipient: "张三", text: "hi" }, d);
    const noText = await sendDingtalkMessage({ target: "person", recipient: "张三", text: "   " }, d);

    expect(wrongTarget.details.error).toBe("validation");
    expect(wrongTarget.content[0].text).toContain("person, group");
    expect(noText.details.error).toBe("validation");
    expect(runDws).not.toHaveBeenCalled();
  });
});

describe("注册表里的 send_dingtalk_message", () => {
  it("被 pi_work_call 分发到，并注入假调用器", async () => {
    const { deps: d } = deps((argv) => (isAuth(argv) ? SIGNED_IN : isSend(argv) ? SENT : undefined));
    const result = await runPiWorkCall(
      {
        action: "call",
        name: "send_dingtalk_message",
        arguments: { target: "group", recipient: "cidA", text: "开门" },
      },
      schedulerCapability,
      { sessionId: "" },
      channelActionDeps,
      d,
    );

    expect(result.details).toMatchObject({ capability: "send_dingtalk_message", sent: true });
    expect(result.content[0].text).toContain("message id: om-1");
  });

  it("能被 search 按中文关键词检索到", async () => {
    const result = await runPiWorkCall({ action: "search", query: "钉钉 发消息" });
    const matches = "matches" in result.details ? result.details.matches : [];
    expect(matches.map((match) => match.name)).toContain("send_dingtalk_message");
  });

  it("摘要写明收不回，纪律覆盖复述、收不回、多候选问人、收件不存在与不支持的能力", () => {
    expect(PLATFORM_CAPABILITIES.send_dingtalk_message.summary).toContain("cannot be unsent");
    const guidelines = SEND_DINGTALK_MESSAGE_GUIDELINES.join("\n").toLowerCase();
    expect(guidelines).toContain("repeat the recipient and the body back to the user once");
    expect(guidelines).toContain("cannot be unsent");
    expect(guidelines).toContain("let the user choose");
    expect(guidelines).toContain("no such target");
    expect(guidelines).toContain("never build `dws` commands in bash");
    expect(guidelines).toContain("ding reminders and ai cards");
    expect(PLATFORM_CAPABILITIES.send_dingtalk_message.guidelines).toBe(SEND_DINGTALK_MESSAGE_GUIDELINES);
  });
});
