import { beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/dingtalk/login/route";
import { clearDingTalkLoginSessions } from "@/lib/server/dingtalk/login";

function poll(query: string): Response {
  return GET(new Request(`http://localhost/api/dingtalk/login${query}`));
}

beforeEach(() => {
  clearDingTalkLoginSessions();
});

describe("dingtalk device login route", () => {
  it("rejects a poll without a session id", async () => {
    const response = poll("?cursor=0");

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_session" });
  });

  it("answers an unknown session as expired", async () => {
    const response = poll("?sessionId=424242&cursor=0");

    expect(response.status).toBe(410);
    await expect(response.json()).resolves.toEqual({ error: "expired" });
  });
});
