import { describe, expect, it } from "vitest";
import { EN_TRANSLATIONS, ZH_TRANSLATIONS } from "@/lib/shared/i18n-dict";
import {
  DINGTALK_ACTION_ERROR_CODES,
  DINGTALK_ACTION_ERROR_FALLBACK,
  DINGTALK_AUTH_PHASES,
  DINGTALK_DWS_INSTALL_COMMAND,
  DINGTALK_DWS_MIN_VERSION,
  DINGTALK_TOKEN_STATES,
  dingtalkActionErrorKey,
  dingtalkAuthLabelKey,
  dingtalkTokenLabelKey,
  normalizeDingTalkAuth,
  normalizeDingTalkDwsVersion,
  selectDingTalkTokenState,
  unreadableDingTalkStatus,
  withDingTalkTokenState,
  type DingTalkAccount,
  type DingTalkDwsOutput,
} from "@/lib/shared/dingtalk-auth";

const UNKNOWN_VERSION = {
  current: null,
  required: DINGTALK_DWS_MIN_VERSION,
  outdated: false,
};

function versionOutput(stdout: string): DingTalkDwsOutput {
  return output({ stdout });
}

const ACCOUNT: DingTalkAccount = {
  corpName: "示例组织",
  userName: "张三",
  expiresAt: "2026-12-31T08:00:00Z",
  tokenValid: true,
  refreshTokenValid: true,
};

const NOW = Date.parse("2026-06-01T00:00:00Z");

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
      version: UNKNOWN_VERSION,
    });
  });

  it("reads no probe result as not installed", () => {
    expect(normalizeDingTalkAuth(null).phase).toBe("not-installed");
  });

  it("reads an explicit false as signed out", () => {
    const status = normalizeDingTalkAuth(
      output({ stdout: JSON.stringify({ authenticated: false, token_valid: false }) }),
    );

    expect(status).toEqual({
      phase: "signed-out",
      account: null,
      reason: null,
      detail: null,
      version: UNKNOWN_VERSION,
    });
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

describe("dingtalk token state", () => {
  it("keeps a live expiry as valid even before dws flips the flag", () => {
    expect(selectDingTalkTokenState(ACCOUNT, NOW)).toBe("valid");
  });

  it("reads an expired expiry as expired", () => {
    expect(selectDingTalkTokenState(ACCOUNT, Date.parse("2027-01-01T00:00:00Z"))).toBe("expired");
  });

  it("reads an expired access token that can still be refreshed as expired", () => {
    const account: DingTalkAccount = {
      ...ACCOUNT,
      expiresAt: null,
      tokenValid: false,
      refreshTokenValid: true,
    };

    expect(selectDingTalkTokenState(account, NOW)).toBe("expired");
  });

  it("stays quiet about a missing token flag so an old dws is not called expired", () => {
    const account: DingTalkAccount = {
      ...ACCOUNT,
      expiresAt: null,
      tokenValid: false,
      refreshTokenValid: false,
    };

    expect(selectDingTalkTokenState(account, NOW)).toBe("valid");
  });
});

describe("dingtalk auth snapshot", () => {
  it("marks a signed-in snapshot whose token ran out", () => {
    const status = normalizeDingTalkAuth(output({ stdout: SIGNED_IN_JSON }));

    expect(withDingTalkTokenState(status, Date.parse("2027-01-01T00:00:00Z")).tokenExpired).toBe(
      true,
    );
    expect(withDingTalkTokenState(status, NOW).tokenExpired).toBe(false);
  });

  it("never marks a snapshot without an account as expired", () => {
    const status = normalizeDingTalkAuth(
      output({ stdout: JSON.stringify({ authenticated: false }) }),
    );

    expect(withDingTalkTokenState(status, NOW)).toMatchObject({
      phase: "signed-out",
      tokenExpired: false,
    });
  });

  it("marks an unreadable snapshot as unexpired rather than guessing", () => {
    expect(unreadableDingTalkStatus("boom")).toMatchObject({
      phase: "unreadable",
      detail: "boom",
      tokenExpired: false,
    });
  });
});

describe("dingtalk dws version", () => {
  it("reads a plain version string", () => {
    expect(normalizeDingTalkDwsVersion(versionOutput("1.0.72")).current).toBe("1.0.72");
  });

  it("reads a version inside dws own banner", () => {
    expect(normalizeDingTalkDwsVersion(versionOutput("dws version v1.0.72 (abc123)")).current).toBe(
      "1.0.72",
    );
  });

  it("calls a version below the required one outdated", () => {
    const version = normalizeDingTalkDwsVersion(versionOutput("dws 0.2.13"));

    expect(version).toEqual({ current: "0.2.13", required: DINGTALK_DWS_MIN_VERSION, outdated: true });
  });

  it("accepts the required version itself", () => {
    expect(normalizeDingTalkDwsVersion(versionOutput(`dws ${DINGTALK_DWS_MIN_VERSION}`)).outdated).toBe(
      false,
    );
  });

  it("never blocks on an unparsable version probe", () => {
    expect(normalizeDingTalkDwsVersion(versionOutput("dev build"))).toEqual(UNKNOWN_VERSION);
    expect(normalizeDingTalkDwsVersion(versionOutput(""))).toEqual(UNKNOWN_VERSION);
    expect(normalizeDingTalkDwsVersion(output({ exitCode: 1, stderr: "boom" }))).toEqual(
      UNKNOWN_VERSION,
    );
    expect(normalizeDingTalkDwsVersion(null)).toEqual(UNKNOWN_VERSION);
  });

  it("carries the version into the status it was read with", () => {
    const status = normalizeDingTalkAuth(
      output({ stdout: SIGNED_IN_JSON }),
      versionOutput("dws 0.1.0"),
    );

    expect(status.phase).toBe("signed-in");
    expect(status.version.outdated).toBe(true);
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

  it("reads an authenticated snapshot as signed in even when dws adds a reason", () => {
    const status = normalizeDingTalkAuth(
      output({
        stdout: JSON.stringify({ authenticated: true, user_name: "张三", reason: "profile note" }),
      }),
    );

    expect(status.phase).toBe("signed-in");
    expect(status.account?.userName).toBe("张三");
    expect(status.detail).toBeNull();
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

  it("gives every token state a label in both languages", () => {
    for (const state of DINGTALK_TOKEN_STATES) {
      const key = dingtalkTokenLabelKey(state);
      expect(zh[key]).toBeTruthy();
      expect(en[key]).toBeTruthy();
      expect(zh[key]).not.toBe(key);
    }
  });

  it("tells an expired token apart from never signing in", () => {
    expect(zh[dingtalkTokenLabelKey("expired")]).toBe("令牌已过期，重新登录一次就能续上");
    expect(zh[dingtalkTokenLabelKey("valid")]).not.toBe(zh[dingtalkTokenLabelKey("expired")]);
  });

  it("names the three account entries", () => {
    expect(zh["Sign in"]).toBe("登录");
    expect(zh["Sign in again"]).toBe("重新登录");
    expect(zh["Sign out"]).toBe("登出");
    for (const key of ["Sign in", "Sign in again", "Sign out"]) expect(en[key]).toBe(key);
  });

  it("says an outdated dws needs an upgrade instead of showing a flag error", () => {
    expect(zh["dingtalk.dwsOutdated"]).toContain("升级");
    expect(zh["dingtalk.dwsOutdated"]).toContain("{current}");
    expect(en["dingtalk.dwsOutdated"]).toContain("{required}");
  });

  it("只把已知错误码翻成人话，未知码回落到一句通用文案", () => {
    for (const code of DINGTALK_ACTION_ERROR_CODES) {
      const key = dingtalkActionErrorKey(code);
      expect(key, code).not.toBe(code);
      expect(zh[key], code).toBeTruthy();
      expect(en[key], code).toBeTruthy();
    }
    expect(dingtalkActionErrorKey("HTTP 500")).toBe(DINGTALK_ACTION_ERROR_FALLBACK);
    expect(dingtalkActionErrorKey("not_implemented")).toBe(DINGTALK_ACTION_ERROR_FALLBACK);
    expect(zh[DINGTALK_ACTION_ERROR_FALLBACK]).toBeTruthy();
    expect(en[DINGTALK_ACTION_ERROR_FALLBACK]).toBeTruthy();
    expect(zh[DINGTALK_ACTION_ERROR_FALLBACK]).not.toBe(DINGTALK_ACTION_ERROR_FALLBACK);
  });

  it("落一句企业管理员要开 CLI 访问管理的前置条件", () => {
    expect(ZH_TRANSLATIONS["dingtalk.cliAccess"]).toContain("CLI 访问管理");
    expect(EN_TRANSLATIONS["dingtalk.cliAccess"]).toContain("CLI access management");
  });

  it("offers one install command that can be pasted as is", () => {
    expect(DINGTALK_DWS_INSTALL_COMMAND).toContain("install.sh");
    expect(DINGTALK_DWS_INSTALL_COMMAND.startsWith("curl -fsSL https://")).toBe(true);
  });
});
