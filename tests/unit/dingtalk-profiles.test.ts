import { describe, expect, it, vi } from "vitest";
import type { DingTalkDwsRunner } from "@/lib/server/dingtalk/dws";
import {
  DWS_AUTH_LOGOUT_ARGV,
  DWS_PROFILE_LIST_ARGV,
  dwsProfileSwitchArgv,
  readDingTalkProfiles,
  signOutDingTalkAccount,
  switchDingTalkProfile,
} from "@/lib/server/dingtalk/profiles";
import {
  dingtalkProfileLabel,
  normalizeDingTalkProfiles,
  type DingTalkDwsOutput,
} from "@/lib/shared/dingtalk-auth";

function runner(output: DingTalkDwsOutput): DingTalkDwsRunner & { run: ReturnType<typeof vi.fn> } {
  return { run: vi.fn(async () => output) };
}

const OK: DingTalkDwsOutput = { exitCode: 0, stdout: "", stderr: "", notFound: false };

const PROFILES_JSON = JSON.stringify({
  current: "ding-acme:u1",
  profiles: [
    { id: "ding-acme:u1", corp_name: "Acme", user_name: "Zhang San", current: true },
    { id: "ding-beta:u2", corp_name: "Beta", user_name: "Li Si", current: false },
  ],
});

describe("dingtalk profile list argv contract", () => {
  it("asks dws for the profile list as json", async () => {
    const dws = runner({ ...OK, stdout: PROFILES_JSON });

    await readDingTalkProfiles(dws);

    expect(dws.run).toHaveBeenCalledWith(DWS_PROFILE_LIST_ARGV);
    expect([...DWS_PROFILE_LIST_ARGV]).toEqual(["profile", "list", "-f", "json"]);
  });

  it("returns every identity together with the current one", async () => {
    const dws = runner({ ...OK, stdout: PROFILES_JSON });

    const result = await readDingTalkProfiles(dws);

    expect(result).toEqual({
      ok: true,
      list: {
        currentId: "ding-acme:u1",
        profiles: [
          { id: "ding-acme:u1", corpName: "Acme", userName: "Zhang San", current: true },
          { id: "ding-beta:u2", corpName: "Beta", userName: "Li Si", current: false },
        ],
      },
    });
  });

  it("reports the dws exit code and its own words when the list cannot be read", async () => {
    const dws = runner({ exitCode: 3, stdout: "", stderr: "unknown flag: -f", notFound: false });

    const result = await readDingTalkProfiles(dws);

    expect(result).toEqual({ ok: false, detail: "dws exited with 3: unknown flag: -f" });
  });

  it("treats unparsable output as unreadable instead of an empty list", async () => {
    const dws = runner({ ...OK, stdout: "not json" });

    expect(await readDingTalkProfiles(dws)).toEqual({
      ok: false,
      detail: "dws exited with 0: not json",
    });
  });
});

describe("dingtalk profile switch argv contract", () => {
  it("switches by the stable corpId:userId profile id", async () => {
    const dws = runner(OK);

    await switchDingTalkProfile("ding-beta:u2", dws);

    expect(dws.run).toHaveBeenCalledWith(["profile", "switch", "ding-beta:u2", "-y"]);
    expect(dwsProfileSwitchArgv("ding-beta:u2")).toEqual([
      "profile",
      "switch",
      "ding-beta:u2",
      "-y",
    ]);
  });

  it("reports the switch as done only on exit code zero", async () => {
    expect(await switchDingTalkProfile("ding-beta:u2", runner(OK))).toEqual({ ok: true });
    expect(
      await switchDingTalkProfile(
        "ding-beta:u2",
        runner({ exitCode: 2, stdout: "", stderr: "profile not found", notFound: false }),
      ),
    ).toEqual({ ok: false, detail: "dws exited with 2: profile not found" });
  });

  it("counts a killed dws process as a failure", async () => {
    const dws = runner({ exitCode: null, stdout: "", stderr: "", notFound: false });

    expect(await switchDingTalkProfile("ding-beta:u2", dws)).toEqual({
      ok: false,
      detail: "dws exited with unknown",
    });
  });
});

describe("dingtalk logout argv contract", () => {
  it("clears the local dws credentials", async () => {
    const dws = runner(OK);

    await signOutDingTalkAccount(dws);

    expect(dws.run).toHaveBeenCalledWith(DWS_AUTH_LOGOUT_ARGV);
    expect([...DWS_AUTH_LOGOUT_ARGV]).toEqual(["auth", "logout", "-y"]);
  });

  it("leaves the failure to the caller when dws refuses", async () => {
    const dws = runner({ exitCode: 2, stdout: "", stderr: "no token", notFound: false });

    expect(await signOutDingTalkAccount(dws)).toEqual({
      ok: false,
      detail: "dws exited with 2: no token",
    });
  });
});

describe("reading the profile list off dws output", () => {
  it("accepts a bare array of profiles", () => {
    const output: DingTalkDwsOutput = {
      ...OK,
      stdout: JSON.stringify([
        { id: "ding-acme:u1", corp_name: "Acme", user_name: "Zhang San", current: true },
        { id: "ding-beta:u2", corp_name: "Beta", user_name: "Li Si" },
      ]),
    };

    expect(normalizeDingTalkProfiles(output)).toEqual({
      currentId: "ding-acme:u1",
      profiles: [
        { id: "ding-acme:u1", corpName: "Acme", userName: "Zhang San", current: true },
        { id: "ding-beta:u2", corpName: "Beta", userName: "Li Si", current: false },
      ],
    });
  });

  it("drops rows without a stable id", () => {
    const output: DingTalkDwsOutput = {
      ...OK,
      stdout: JSON.stringify({ profiles: [{ corp_name: "Acme" }, { id: "ding-acme:u1" }] }),
    };

    expect(normalizeDingTalkProfiles(output)?.profiles).toEqual([
      { id: "ding-acme:u1", corpName: null, userName: null, current: false },
    ]);
  });

  it("has no current identity when dws names none", () => {
    const output: DingTalkDwsOutput = {
      ...OK,
      stdout: JSON.stringify({ profiles: [{ id: "ding-acme:u1" }] }),
    };

    expect(normalizeDingTalkProfiles(output)).toEqual({
      currentId: null,
      profiles: [{ id: "ding-acme:u1", corpName: null, userName: null, current: false }],
    });
  });

  it("gives nothing back when dws is missing", () => {
    expect(
      normalizeDingTalkProfiles({ exitCode: null, stdout: "", stderr: "", notFound: true }),
    ).toBeNull();
  });
});

describe("picking the current identity", () => {
  const list = {
    currentId: "ding-beta:u2",
    profiles: [
      { id: "ding-acme:u1", corpName: "Acme", userName: "Zhang San", current: false },
      { id: "ding-beta:u2", corpName: "Beta", userName: "Li Si", current: true },
    ],
  };

  it("labels an identity by its organization and account", () => {
    expect(dingtalkProfileLabel(list.profiles[1])).toBe("Beta · Li Si");
  });

  it("falls back to the profile id when dws names no organization", () => {
    expect(
      dingtalkProfileLabel({ id: "ding-beta:u2", corpName: null, userName: null, current: true }),
    ).toBe("ding-beta:u2");
  });
});
