import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { DingTalkMainView } from "@/components/panels/DingTalkMainView";
import {
  DINGTALK_DWS_INSTALL_COMMAND,
  DINGTALK_DWS_MIN_VERSION,
  type DingTalkAuthSnapshot,
  type DingTalkProfileOverview,
} from "@/lib/shared/dingtalk-auth";

const panel = vi.hoisted(() => ({
  view: {
    loaded: true,
    loadError: null,
    status: null,
    profiles: null,
    acting: false,
    actionError: null,
    actionDetail: null,
    login: {
      sessionId: null,
      cursor: 0,
      output: "",
      pending: false,
      phase: null,
      exitCode: null,
      detail: null,
    },
  } as {
    loaded: boolean;
    loadError: string | null;
    status: DingTalkAuthSnapshot | null;
    profiles: DingTalkProfileOverview | null;
    acting: boolean;
    actionError: string | null;
    actionDetail: string | null;
    login: {
      sessionId: number | null;
      cursor: number;
      output: string;
      pending: boolean;
      phase: "waiting" | "signed-in" | "failed" | null;
      exitCode: number | null;
      detail: string | null;
    };
  },
}));

vi.mock("@/lib/client/dingtalk-panel", () => ({
  cancelDingTalkLogin: vi.fn(),
  openDingTalk: vi.fn(),
  reloadDingTalkStatus: vi.fn(),
  signInToDingTalk: vi.fn(),
  signOutOfDingTalk: vi.fn(),
  switchDingTalkProfile: vi.fn(),
  useDingTalkPanel: () => ({ view: panel.view, pages: [] }),
}));

const VERSION = { current: "1.0.72", required: DINGTALK_DWS_MIN_VERSION, outdated: false };

function snapshot(partial: Partial<DingTalkAuthSnapshot>): DingTalkAuthSnapshot {
  return {
    phase: "signed-out",
    account: null,
    reason: null,
    detail: null,
    version: VERSION,
    tokenExpired: false,
    ...partial,
  };
}

const TWO_IDENTITIES: DingTalkProfileOverview = {
  currentId: "ding-acme:u1",
  profiles: [
    { id: "ding-acme:u1", corpName: "Acme", userName: "Zhang San", current: true },
    { id: "ding-beta:u2", corpName: "Beta", userName: "Li Si", current: false },
  ],
  error: null,
};

const SIGNED_IN = snapshot({
  phase: "signed-in",
  account: {
    corpName: "Acme",
    userName: "Zhang San",
    expiresAt: "2026-12-31T08:00:00Z",
    tokenValid: true,
    refreshTokenValid: true,
  },
});

function markup(status: DingTalkAuthSnapshot, extra: Partial<typeof panel.view> = {}): string {
  panel.view = {
    ...panel.view,
    loaded: true,
    loadError: null,
    status,
    profiles: null,
    acting: false,
    actionError: null,
    actionDetail: null,
    login: IDLE_LOGIN,
    ...extra,
  };
  return renderToStaticMarkup(
    createElement(I18nProvider, null, createElement(DingTalkMainView, { visible: false })),
  );
}

const DINGTALK_DEVICE_LOG =
  "To sign in, open https://login.example.test/device and enter the code ABCD-1234.\n";

const IDLE_LOGIN = panel.view.login;

function waiting(output: string, partial: Partial<typeof panel.view.login> = {}) {
  return { login: { ...IDLE_LOGIN, sessionId: 7, pending: true, phase: "waiting" as const, output, ...partial } };
}

describe("dingtalk main view renders the dws state it was handed", () => {
  it("shows the install command when dws is missing", () => {
    const html = markup(snapshot({ phase: "not-installed" }));

    expect(html).toContain(DINGTALK_DWS_INSTALL_COMMAND);
    expect(html).not.toContain(">Sign in<");
  });

  it("offers one sign-in entry when dws has nobody signed in", () => {
    const html = markup(snapshot({ phase: "signed-out" }));

    expect(html).toContain(">Sign in<");
    expect(html).not.toContain(">Sign out<");
    expect(html).not.toContain(DINGTALK_DWS_INSTALL_COMMAND);
  });

  it("shows the organization, the account and the expiry once signed in", () => {
    const html = markup(SIGNED_IN);

    expect(html).toContain("Acme · Zhang San");
    expect(html).toContain("Token expires");
    expect(html).toContain(">Sign in again<");
    expect(html).toContain(">Sign out<");
  });

  it("tells an expired token apart from never signing in", () => {
    const html = markup({ ...SIGNED_IN, tokenExpired: true });

    expect(html).toContain("DingTalk token expired, sign in again to refresh it");
    expect(html).toContain(">Sign in again<");
    expect(html).not.toContain("Not signed in to DingTalk");
  });

  it("sends a broken read to the command that can explain it instead of calling it signed out", () => {
    const html = markup(
      snapshot({
        phase: "unreadable",
        reason: "token store is corrupt",
        detail: "dws exited with 2: token store is corrupt",
      }),
    );

    expect(html).toContain("Run dws auth status on this machine");
    expect(html).toContain("token store is corrupt");
    expect(html).not.toContain("Not signed in to DingTalk");
    expect(html).not.toContain(">Sign in<");
  });

  it("asks for an upgrade when dws is older than the capabilities need", () => {
    const html = markup(
      snapshot({ version: { current: "0.1.0", required: DINGTALK_DWS_MIN_VERSION, outdated: true } }),
    );

    expect(html).toContain("0.1.0");
    expect(html).toContain(DINGTALK_DWS_MIN_VERSION);
  });

  it("says nothing about versions when the probe could not read one", () => {
    const html = markup(SIGNED_IN);

    expect(html).not.toContain(DINGTALK_DWS_MIN_VERSION);
  });

  it("offers the other dws identities as a choice once there are several", () => {
    const html = markup(SIGNED_IN, { profiles: TWO_IDENTITIES });

    expect(html).toContain("<select");
    expect(html).toContain("Acme · Zhang San");
    expect(html).toContain("Beta · Li Si");
    expect(html).toContain("selected");
  });

  it("keeps the selector out of the way when dws knows only one identity", () => {
    const html = markup(SIGNED_IN, {
      profiles: {
        currentId: "ding-acme:u1",
        profiles: [{ id: "ding-acme:u1", corpName: "Acme", userName: "Zhang San", current: true }],
        error: null,
      },
    });

    expect(html).not.toContain("<select");
  });

  it("still shows the login state when the identity list could not be read", () => {
    const html = markup(SIGNED_IN, {
      profiles: {
        profiles: [],
        currentId: null,
        error: "dws exited with 3: unknown flag: -f",
      },
    });

    expect(html).toContain("Acme · Zhang San");
    expect(html).toContain("Could not read the organization identities");
  });

  it("says signing out only clears the local dws credentials", () => {
    const html = markup(SIGNED_IN);

    expect(html).toContain("only clears the dws credentials on this machine");
  });

  it("shows what a failed action said, in dws words", () => {
    const html = markup(SIGNED_IN, {
      actionError: "dws_failed",
      actionDetail: "dws exited with 3: unknown profile",
    });

    expect(html).toContain("dws reported an error only it knows about");
    expect(html).toContain("dws exited with 3: unknown profile");
  });

  it("sends a code it does not know to one generic sentence and keeps dws words apart", () => {
    const html = markup(snapshot({ phase: "signed-out" }), {
      actionError: "invalid_json",
      actionDetail: "{\"error\":\"invalid_json\"}",
    });

    expect(html).toContain("The request the page sent was incomplete");
    expect(html).toContain("invalid_json");
  });

  it("falls back to one generic sentence for a code no layer defined", () => {
    const html = markup(snapshot({ phase: "signed-out" }), { actionError: "HTTP 500" });

    expect(html).toContain("That step did not go through");
    expect(html).not.toContain(">HTTP 500<");
  });

  it("says an admin has to turn on CLI access management before signing in", () => {
    const html = markup(snapshot({ phase: "signed-out" }));

    expect(html).toContain("CLI access management");
  });

  it("says the same when the dws login state cannot be read", () => {
    const html = markup(snapshot({ phase: "unreadable", detail: "dws exited with 2: locked" }));

    expect(html).toContain("CLI access management");
    expect(html).toContain("dws exited with 2: locked");
  });

  it("keeps the admin note out of the signed-in state", () => {
    expect(markup(SIGNED_IN)).not.toContain("CLI access management");
  });
});

describe("dingtalk main view follows a device login", () => {
  it("puts the authorization code up front and keeps the raw output", () => {
    const html = markup(snapshot({ phase: "signed-out" }), waiting(DINGTALK_DEVICE_LOG));

    expect(html).toContain("ABCD-1234");
    expect(html).toContain("data-dingtalk-log");
    expect(html).toContain("enter the code ABCD-1234");
    expect(html).not.toContain(">Sign in<");
  });

  it("makes the verification link clickable", () => {
    const html = markup(snapshot({ phase: "signed-out" }), waiting(DINGTALK_DEVICE_LOG));

    expect(html).toContain('href="https://login.example.test/device"');
    expect(html).toContain("Open the DingTalk approval page");
  });

  it("shows why the login died instead of waiting forever", () => {
    const html = markup(snapshot({ phase: "signed-out" }), {
      login: {
        ...IDLE_LOGIN,
        sessionId: 7,
        pending: false,
        phase: "failed",
        exitCode: 3,
        detail: "error: the admin has not enabled CLI access",
      },
    });

    expect(html).toContain("exit code 3");
    expect(html).toContain("the admin has not enabled CLI access");
    expect(html).toContain(">Sign in again<");
  });
});
