import { describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  switchDingTalkProfile: vi.fn(),
  signOutDingTalkAccount: vi.fn(),
}));

vi.mock("@/lib/server/dingtalk/profiles", () => server);

import { POST as postLogout } from "@/app/api/dingtalk/logout/route";
import { POST as postSwitch } from "@/app/api/dingtalk/profile/switch/route";

function switchRequest(body: string): Request {
  return new Request("http://localhost/api/dingtalk/profile/switch", {
    method: "POST",
    body,
    headers: { "content-type": "application/json" },
  });
}

describe("dingtalk profile switch route", () => {
  it("switches by the id it was handed", async () => {
    server.switchDingTalkProfile.mockResolvedValue({ ok: true });

    const res = await postSwitch(switchRequest(JSON.stringify({ id: "ding-beta:u2" })));

    expect(server.switchDingTalkProfile).toHaveBeenCalledWith("ding-beta:u2");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("refuses a body that names no identity", async () => {
    const res = await postSwitch(switchRequest(JSON.stringify({ id: "  " })));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "profile_id_required" });
    expect(server.switchDingTalkProfile).not.toHaveBeenCalled();
  });

  it("refuses a body that is not json", async () => {
    const res = await postSwitch(switchRequest("nope"));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_json" });
  });

  it("passes dws own words through when the switch fails", async () => {
    server.switchDingTalkProfile.mockResolvedValue({
      ok: false,
      detail: "dws exited with 3: unknown profile",
    });

    const res = await postSwitch(switchRequest(JSON.stringify({ id: "gone:u9" })));

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: "dws_failed",
      detail: "dws exited with 3: unknown profile",
    });
  });
});

describe("dingtalk logout route", () => {
  it("clears the local credentials and reports it", async () => {
    server.signOutDingTalkAccount.mockResolvedValue({ ok: true });

    const res = await postLogout();

    expect(server.signOutDingTalkAccount).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("says so when dws refuses to sign out", async () => {
    server.signOutDingTalkAccount.mockResolvedValue({ ok: false, detail: "dws exited with 2: no token" });

    const res = await postLogout();

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "dws_failed", detail: "dws exited with 2: no token" });
  });
});
