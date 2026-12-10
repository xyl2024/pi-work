import { describe, expect, it } from "vitest";
import { EN_TRANSLATIONS, ZH_TRANSLATIONS } from "@/lib/shared/i18n-dict";
import {
  DINGTALK_AUTH_PHASES,
  DINGTALK_DWS_INSTALL_COMMAND,
  dingtalkAuthLabelKey,
  normalizeDingTalkAuth,
  type DingTalkDwsOutput,
} from "@/lib/shared/dingtalk-auth";

function output(partial: Partial<DingTalkDwsOutput>): DingTalkDwsOutput {
  return { exitCode: 0, stdout: "", stderr: "", notFound: false, ...partial };
}

const SIGNED_IN_JSON = JSON.stringify({
  authenticated: true,
  token_valid: true,
  refresh_token_valid: true,
  expires_at: "2026-12-31T08:00:00Z",
  corp_name: "示例组织",
  user_name: "张三",
});

describe("dingtalk auth phases", () => {
  it("reads a missing dws binary as not installed", () => {
    expect(normalizeDingTalkAuth(output({ exitCode: null, notFound: true }))).toEqual({
      phase: "not-installed",
      account: null,
      reason: null,
      detail: null,
    });
  });

  it("reads no probe result as not installed", () => {
    expect(normalizeDingTalkAuth(null).phase).toBe("not-installed");
  });

  it("reads an explicit false as signed out", () => {
    const status = normalizeDingTalkAuth(
      output({ stdout: JSON.stringify({ authenticated: false, token_valid: false }) }),
    );

    expect(status).toEqual({ phase: "signed-out", account: null, reason: null, detail: null });
  });

  it("reads a full snapshot as signed in", () => {
    const status = normalizeDingTalkAuth(output({ stdout: SIGNED_IN_JSON }));

    expect(status.phase).toBe("signed-in");
    expect(status.account).toEqual({
      corpName: "示例组织",
      userName: "张三",
      expiresAt: "2026-12-31T08:00:00Z",
      tokenValid: true,
      refreshTokenValid: true,
    });
  });

  it("drops blank account fields instead of showing empty strings", () => {
    const status = normalizeDingTalkAuth(
      output({
        stdout: JSON.stringify({ authenticated: true, corp_name: "  ", user_name: "张三" }),
      }),
    );

    expect(status.account?.corpName).toBe(null);
    expect(status.account?.userName).toBe("张三");
  });

  it("keeps a missing token validity flag out of the signed-in account", () => {
    const status = normalizeDingTalkAuth(output({ stdout: JSON.stringify({ authenticated: true }) }));

    expect(status.account?.tokenValid).toBe(false);
    expect(status.account?.refreshTokenValid).toBe(false);
  });
});

describe("dingtalk auth unreadable", () => {
  it("treats a non-zero exit as unreadable and keeps the raw output", () => {
    const status = normalizeDingTalkAuth(
      output({ exitCode: 2, stdout: "", stderr: "authentication locked" }),
    );

    expect(status.phase).toBe("unreadable");
    expect(status.detail).toBe("dws exited with 2: authentication locked");
  });

  it("treats a non-JSON payload as unreadable and keeps stdout", () => {
    const status = normalizeDingTalkAuth(output({ stdout: "not json at all" }));

    expect(status.phase).toBe("unreadable");
    expect(status.detail).toContain("not json at all");
  });

  it("treats an empty payload as unreadable", () => {
    expect(normalizeDingTalkAuth(output({ stdout: "   " })).phase).toBe("unreadable");
  });

  it("never reads a reason as signed out", () => {
    const status = normalizeDingTalkAuth(
      output({
        stdout: JSON.stringify({ authenticated: false, reason: "token store is corrupt" }),
      }),
    );

    expect(status.phase).toBe("unreadable");
    expect(status.reason).toBe("token store is corrupt");
  });

  it("ignores an empty reason", () => {
    const status = normalizeDingTalkAuth(
      output({ stdout: JSON.stringify({ authenticated: false, reason: "  " }) }),
    );

    expect(status.phase).toBe("signed-out");
  });

  it("names the exit code when dws prints nothing", () => {
    expect(normalizeDingTalkAuth(output({ exitCode: 5 })).detail).toBe("dws exited with 5");
  });
});

describe("dingtalk auth copy", () => {
  const zh: Record<string, string> = ZH_TRANSLATIONS;
  const en: Record<string, string> = EN_TRANSLATIONS;

  it("gives every phase a label in both languages", () => {
    for (const phase of DINGTALK_AUTH_PHASES) {
      const key = dingtalkAuthLabelKey(phase);
      expect(zh[key]).toBeTruthy();
      expect(en[key]).toBeTruthy();
      expect(zh[key]).not.toBe(key);
    }
  });

  it("says dws is missing before saying anything else", () => {
    expect(zh[dingtalkAuthLabelKey("not-installed")]).toBe("这台机器上没装 dws");
  });

  it("says what this phase does not do", () => {
    expect(ZH_TRANSLATIONS["dingtalk.sendOnly"]).toBe(
      "当前只会主动发送，钉钉里收到的消息不会自动回复。",
    );
    expect(EN_TRANSLATIONS["dingtalk.sendOnly"]).toBe(
      "Pi Work only sends for you; messages that arrive in DingTalk are not answered automatically.",
    );
  });

  it("offers one install command that can be pasted as is", () => {
    expect(DINGTALK_DWS_INSTALL_COMMAND).toContain("install.sh");
    expect(DINGTALK_DWS_INSTALL_COMMAND.startsWith("curl -fsSL https://")).toBe(true);
  });
});
