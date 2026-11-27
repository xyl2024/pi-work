import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OpenApiExecutionConfig } from "@/lib/shared/open-api-execution-config";
import {
  openManagementPanel,
  selectOpenManagementProjects,
  selectOpenManagementPanelDirty,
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

    openManagementPanel.setDraft("/ws/a", { ...CONFIG, toolNames: ["read"] });
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(true);

    openManagementPanel.markSaved("/ws/a", { ...CONFIG, toolNames: ["read"] });
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(false);
  });

  it("keeps drafts per project when switching selection", () => {
    openManagementPanel.setDraft("/ws/a", { ...CONFIG, toolNames: ["read"] });
    openManagementPanel.setDraft("/ws/b", { ...CONFIG, toolNames: ["edit"] });

    const state = openManagementPanel.get();
    expect(state.drafts["/ws/a"].draft.toolNames).toEqual(["read"]);
    expect(state.drafts["/ws/b"].draft.toolNames).toEqual(["edit"]);
    expect(selectOpenManagementPanelDirty(state)).toBe(true);
  });

  it("a freshly seeded draft matching the saved config is not dirty", () => {
    openManagementPanel.setDraft("/ws/a", { ...CONFIG_SAVED, toolNames: null }, { ...CONFIG_SAVED, toolNames: null });

    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(false);

    openManagementPanel.setDraft("/ws/a", { ...CONFIG_SAVED, toolNames: ["read"] });
    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(true);
  });

  it("is clean again after saving every touched project", () => {
    openManagementPanel.setDraft("/ws/a", { ...CONFIG, toolNames: ["read"] });
    openManagementPanel.setDraft("/ws/b", { ...CONFIG, toolNames: ["edit"] });
    openManagementPanel.markSaved("/ws/b", { ...CONFIG, toolNames: ["edit"] });

    expect(selectOpenManagementPanelDirty(openManagementPanel.get())).toBe(true);

    openManagementPanel.markSaved("/ws/a", { ...CONFIG, toolNames: ["read"] });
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
    openManagementPanel.setDraft("/ws/a", { ...CONFIG_SAVED, toolNames: null });
    openManagementPanel.markSaved("/ws/a", { ...CONFIG_SAVED, toolNames: null });
    const confirmAsked = setConfirm(true);

    const allowed = await requestMainViewLeave({ view: "openManagement", intent: "switch_main_view" });

    expect(allowed).toBe(true);
    expect(confirmAsked()).toBe(false);
  });

  it("blocks leaving while a draft is dirty and confirm is cancelled, keeping the draft", async () => {
    openManagementPanel.setDraft("/ws/a", { ...CONFIG_SAVED, toolNames: ["read"] });
    setConfirm(false);

    const allowed = await requestMainViewLeave({ view: "openManagement", intent: "switch_main_view" });

    expect(allowed).toBe(false);
    expect(openManagementPanel.get().drafts["/ws/a"].draft.toolNames).toEqual(["read"]);
  });

  it("discards drafts once the leave is confirmed", async () => {
    openManagementPanel.setDraft("/ws/a", { ...CONFIG_SAVED, toolNames: ["read"] });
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
