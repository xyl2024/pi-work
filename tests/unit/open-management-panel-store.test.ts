import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OpenApiExecutionConfig } from "@/lib/shared/open-api-execution-config";
import { DEFAULT_H5_CONFIG, type H5Config } from "@/lib/shared/h5-config";
import {
  openManagementPanel,
  selectOpenManagementProjects,
  selectOpenManagementPanelDirty,
  selectOpenManagementDraftDirty,
} from "@/lib/client/open-management-panel-store";
import {
  setMainViewLeaveConfirm,
  requestMainViewLeave,
} from "@/lib/client/main-view-leave";

const WS_A = { cwd: "/ws/a", lastUsed: "2026-07-01T10:00:00Z" };
const WS_B = { cwd: "/ws/b", lastUsed: "2026-07-03T10:00:00Z" };
const WS_C = { cwd: "/ws/c", lastUsed: "2026-07-02T10:00:00Z" };

beforeEach(() => {
  openManagementPanel.reset();
});

describe("selectOpenManagementProjects", () => {
  it("merges workspace and configured projects, dropping duplicates", () => {
    const rows = selectOpenManagementProjects(
      [WS_A, WS_B],
      [
        { cwd: "/ws/b", enabled: true },
        { cwd: "/ws/config-only", enabled: false },
      ],
    );

    expect(rows).toEqual([
      { cwd: "/ws/b", lastUsed: WS_B.lastUsed, enabled: true },
      { cwd: "/ws/a", lastUsed: WS_A.lastUsed, enabled: false },
      { cwd: "/ws/config-only", lastUsed: null, enabled: false },
    ]);
  });

  it("sorts workspace projects by lastUsed descending", () => {
    const rows = selectOpenManagementProjects([WS_A, WS_B, WS_C], []);

    expect(rows.map((row) => row.cwd)).toEqual(["/ws/b", "/ws/c", "/ws/a"]);
  });

  it("appends config-only projects after workspace projects", () => {
    const rows = selectOpenManagementProjects(
      [WS_A],
      [
        { cwd: "/cfg/first", enabled: true },
        { cwd: "/cfg/second", enabled: false },
      ],
    );

    expect(rows.map((row) => row.cwd)).toEqual(["/ws/a", "/cfg/first", "/cfg/second"]);
    expect(rows.map((row) => row.enabled)).toEqual([false, true, false]);
  });

  it("still lists a workspace project when the credential store lost it", () => {
    const rows = selectOpenManagementProjects([WS_A], []);

    expect(rows).toEqual([{ cwd: "/ws/a", lastUsed: WS_A.lastUsed, enabled: false }]);
  });
});

describe("openManagementPanel channel tabs", () => {
  it("opens on the API channel", () => {
    expect(openManagementPanel.get().activeChannel).toBe("api");
  });

  it("switches to the H5 channel and back", () => {
    openManagementPanel.selectChannel("h5");
    expect(openManagementPanel.get().activeChannel).toBe("h5");

    openManagementPanel.selectChannel("api");
    expect(openManagementPanel.get().activeChannel).toBe("api");
  });

  it("keeps the chosen channel across a project switch", () => {
    openManagementPanel.init(selectOpenManagementProjects([WS_A, WS_B], []), null);
    openManagementPanel.selectChannel("h5");

    openManagementPanel.select("/ws/a");

    expect(openManagementPanel.get().selectedCwd).toBe("/ws/a");
    expect(openManagementPanel.get().activeChannel).toBe("h5");
  });

  it("falls back to the API channel on reset", () => {
    openManagementPanel.selectChannel("h5");

    openManagementPanel.reset();

    expect(openManagementPanel.get().activeChannel).toBe("api");
  });
});

describe("openManagementPanel default selection", () => {
  it("selects the current session project when it is in the list", () => {
    const rows = selectOpenManagementProjects([WS_A, WS_B], []);

    openManagementPanel.init(rows, "/ws/a");

    expect(openManagementPanel.get().selectedCwd).toBe("/ws/a");
  });

  it("falls back to the first project when the current cwd is absent", () => {
    const rows = selectOpenManagementProjects([WS_A, WS_B], []);

    openManagementPanel.init(rows, "/somewhere/else");

    expect(openManagementPanel.get().selectedCwd).toBe("/ws/b");
  });

  it("falls back to the configured project when no workspace exists", () => {
    const rows = selectOpenManagementProjects([], [{ cwd: "/cfg/x", enabled: true }]);

    openManagementPanel.init(rows, "/cfg/other");

    expect(openManagementPanel.get().selectedCwd).toBe("/cfg/x");
  });

  it("keeps the user's selection when init runs again for a cwd change", () => {
    const rows = selectOpenManagementProjects([WS_A, WS_B], []);

    openManagementPanel.init(rows, null);
    openManagementPanel.select("/ws/a");
    openManagementPanel.init(rows, "/ws/b");

    expect(openManagementPanel.get().selectedCwd).toBe("/ws/a");
  });

  it("falls back to the current cwd when the selection is no longer in the list", () => {
    const rows = selectOpenManagementProjects([WS_A, WS_B], []);

    openManagementPanel.init(rows, null);
    openManagementPanel.select("/ws/gone");
    openManagementPanel.init(rows, "/ws/b");

    expect(openManagementPanel.get().selectedCwd).toBe("/ws/b");
  });
});

describe("openManagementPanel selection", () => {
  it("keeps a disabled configured project selectable", () => {
    const rows = selectOpenManagementProjects([], [{ cwd: "/cfg/off", enabled: false }]);

    openManagementPanel.init(rows, null);
    openManagementPanel.select("/cfg/off");

    expect(openManagementPanel.get().selectedCwd).toBe("/cfg/off");
  });
});

const CONFIG_SAVED: OpenApiExecutionConfig = {
  model: null,
  toolNames: null,
  permissionMode: "full_access",
  thinkingLevel: null,
};

describe("openManagementPanel dirty drafts", () => {
  const CONFIG: OpenApiExecutionConfig = {
    model: null,
    toolNames: null,
    permissionMode: "full_access",
    thinkingLevel: null,
  };

  it("reports dirty only while a draft differs from its saved value", () => {
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(false);

    openManagementPanel.setApiDraft("/ws/a", { ...CONFIG, toolNames: ["read"] });
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(true);

    openManagementPanel.markApiSaved("/ws/a", { ...CONFIG, toolNames: ["read"] });
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(false);
  });

  it("keeps drafts per project when switching selection", () => {
    openManagementPanel.setApiDraft("/ws/a", { ...CONFIG, toolNames: ["read"] });
    openManagementPanel.setApiDraft("/ws/b", { ...CONFIG, toolNames: ["edit"] });

    const state = openManagementPanel.get();
    expect(state.drafts["/ws/a"].api?.draft.toolNames).toEqual(["read"]);
    expect(state.drafts["/ws/b"].api?.draft.toolNames).toEqual(["edit"]);
    expect(selectOpenManagementPanelDirty(state)).toBe(true);
  });

  it("a freshly seeded draft matching the saved config is not dirty", () => {
    openManagementPanel.setApiDraft("/ws/a", { ...CONFIG_SAVED, toolNames: null }, { ...CONFIG_SAVED, toolNames: null });

    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(false);

    openManagementPanel.setApiDraft("/ws/a", { ...CONFIG_SAVED, toolNames: ["read"] });
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(true);
  });

  it("is clean again after saving every touched project", () => {
    openManagementPanel.setApiDraft("/ws/a", { ...CONFIG, toolNames: ["read"] });
    openManagementPanel.setApiDraft("/ws/b", { ...CONFIG, toolNames: ["edit"] });
    openManagementPanel.markApiSaved("/ws/b", { ...CONFIG, toolNames: ["edit"] });

    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(true);

    openManagementPanel.markApiSaved("/ws/a", { ...CONFIG, toolNames: ["read"] });
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(false);
  });
});

describe("openManagementPanel main-view leave guard", () => {
  const setConfirm = (result: boolean) => {
    let asked = false;
    setMainViewLeaveConfirm(() => {
      asked = true;
      return result;
    });
    return () => asked;
  };

  afterEach(() => {
    setMainViewLeaveConfirm(null);
  });

  it("leaves without asking when no draft is dirty", async () => {
    openManagementPanel.setApiDraft("/ws/a", { ...CONFIG_SAVED, toolNames: null });
    openManagementPanel.markApiSaved("/ws/a", { ...CONFIG_SAVED, toolNames: null });
    const confirmAsked = setConfirm(true);

    const allowed = await requestMainViewLeave({ view: "openManagement", intent: "switch_main_view" });

    expect(allowed).toBe(true);
    expect(confirmAsked()).toBe(false);
  });

  it("blocks leaving while a draft is dirty and confirm is cancelled, keeping the draft", async () => {
    openManagementPanel.setApiDraft("/ws/a", { ...CONFIG_SAVED, toolNames: ["read"] });
    setConfirm(false);

    const allowed = await requestMainViewLeave({ view: "openManagement", intent: "switch_main_view" });

    expect(allowed).toBe(false);
    expect(openManagementPanel.get().drafts["/ws/a"].api?.draft.toolNames).toEqual(["read"]);
  });

  it("discards drafts once the leave is confirmed", async () => {
    openManagementPanel.setApiDraft("/ws/a", { ...CONFIG_SAVED, toolNames: ["read"] });
    setConfirm(true);

    const allowed = await requestMainViewLeave({ view: "openManagement", intent: "switch_main_view" });

    expect(allowed).toBe(true);
    expect(openManagementPanel.get().drafts).toEqual({});
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(false);
  });
});

describe("openManagementPanel credential sync", () => {
  it("marks a project enabled in the left column right after enabling", () => {
    openManagementPanel.init(selectOpenManagementProjects([WS_A, WS_B], []), null);

    openManagementPanel.setEnabled("/ws/a", true);

    const row = openManagementPanel.get().rows.find((r) => r.cwd === "/ws/a");
    expect(row?.enabled).toBe(true);
  });

  it("keeps a disabled project in the list with the indicator off", () => {
    openManagementPanel.init(selectOpenManagementProjects([], [{ cwd: "/ws/a", enabled: true }]), null);

    openManagementPanel.setEnabled("/ws/a", false);

    const row = openManagementPanel.get().rows.find((r) => r.cwd === "/ws/a");
    expect(row?.enabled).toBe(false);
    expect(openManagementPanel.get().rows.map((r) => r.cwd)).toContain("/ws/a");
  });
});

const H5_SAVED: H5Config = { ...DEFAULT_H5_CONFIG };

describe("openManagementPanel H5 drafts", () => {
  it("keeps the API and H5 drafts of a project apart", () => {
    openManagementPanel.setApiDraft("/ws/a", { ...CONFIG_SAVED, toolNames: ["read"] });
    openManagementPanel.setH5Draft("/ws/a", { ...H5_SAVED, toolNames: ["bash"] });

    const drafts = openManagementPanel.get().drafts["/ws/a"];
    expect(drafts.api?.draft.toolNames).toEqual(["read"]);
    expect(drafts.h5?.draft.toolNames).toEqual(["bash"]);
  });

  it("reports dirty per tab", () => {
    openManagementPanel.setH5Draft("/ws/a", H5_SAVED, H5_SAVED);
    expect(selectOpenManagementDraftDirty(openManagementPanel.get(), "/ws/a", "h5")).toBe(false);

    openManagementPanel.setH5Draft("/ws/a", { ...H5_SAVED, permissionMode: "full_access" });
    expect(selectOpenManagementDraftDirty(openManagementPanel.get(), "/ws/a", "h5")).toBe(true);
    expect(selectOpenManagementDraftDirty(openManagementPanel.get(), "/ws/a", "api")).toBe(false);
  });

  it("does not go dirty when only the H5 gate or slug changes", () => {
    openManagementPanel.setH5Draft("/ws/a", H5_SAVED, H5_SAVED);
    openManagementPanel.setH5Draft("/ws/a", { ...H5_SAVED, enabled: true, slug: "slug-1" });

    expect(selectOpenManagementDraftDirty(openManagementPanel.get(), "/ws/a", "h5")).toBe(false);
  });

  it("is clean again after saving the H5 draft", () => {
    openManagementPanel.setH5Draft("/ws/a", { ...H5_SAVED, thinkingLevel: "high" });
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(true);

    openManagementPanel.markH5Saved("/ws/a", { ...H5_SAVED, thinkingLevel: "high" });
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(false);
  });

  it("keeps H5 drafts across a tab switch", () => {
    openManagementPanel.setH5Draft("/ws/a", { ...H5_SAVED, thinkingLevel: "low" });

    openManagementPanel.selectChannel("h5");
    openManagementPanel.selectChannel("api");

    expect(openManagementPanel.get().drafts["/ws/a"].h5?.draft.thinkingLevel).toBe("low");
    expect(selectOpenManagementDraftDirty(openManagementPanel.get(), "/ws/a", "h5")).toBe(true);
  });

  it("reports a changed model whitelist as dirty until it is saved", () => {
    openManagementPanel.setH5Draft("/ws/a", H5_SAVED, H5_SAVED);
    expect(selectOpenManagementDraftDirty(openManagementPanel.get(), "/ws/a", "h5")).toBe(false);

    const whitelisted = {
      ...H5_SAVED,
      allowedModels: [{ provider: "openai", modelId: "gpt-5" }],
    };
    openManagementPanel.setH5Draft("/ws/a", whitelisted);
    expect(selectOpenManagementDraftDirty(openManagementPanel.get(), "/ws/a", "h5")).toBe(true);

    openManagementPanel.markH5Saved("/ws/a", whitelisted);
    expect(selectOpenManagementDraftDirty(openManagementPanel.get(), "/ws/a", "h5")).toBe(false);
  });

  it("reports a changed tool set as dirty until it is saved", () => {
    openManagementPanel.setH5Draft("/ws/a", H5_SAVED, H5_SAVED);

    const narrowed = { ...H5_SAVED, toolNames: ["read"] };
    openManagementPanel.setH5Draft("/ws/a", narrowed);
    expect(selectOpenManagementDraftDirty(openManagementPanel.get(), "/ws/a", "h5")).toBe(true);

    openManagementPanel.markH5Saved("/ws/a", narrowed);
    expect(selectOpenManagementDraftDirty(openManagementPanel.get(), "/ws/a", "h5")).toBe(false);
  });

  it("blocks leaving while an H5 draft is dirty", async () => {
    openManagementPanel.setH5Draft("/ws/a", { ...H5_SAVED, thinkingLevel: "high" });
    setMainViewLeaveConfirm(() => false);

    const allowed = await requestMainViewLeave({ view: "openManagement", intent: "switch_main_view" });

    expect(allowed).toBe(false);
    openManagementPanel.markH5Saved("/ws/a", { ...H5_SAVED, thinkingLevel: "high" });
    setMainViewLeaveConfirm(null);
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(false);
  });
});
