import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OpenApiExecutionConfig } from "@/lib/shared/open-api-execution-config";
import {
  openApiPanel,
  selectOpenApiProjects,
  selectOpenApiPanelDirty,
} from "@/lib/client/open-api-panel-store";
import {
  setMainViewLeaveConfirm,
  requestMainViewLeave,
} from "@/lib/client/main-view-leave";

const WS_A = { cwd: "/ws/a", lastUsed: "2026-07-01T10:00:00Z" };
const WS_B = { cwd: "/ws/b", lastUsed: "2026-07-03T10:00:00Z" };
const WS_C = { cwd: "/ws/c", lastUsed: "2026-07-02T10:00:00Z" };

beforeEach(() => {
  openApiPanel.reset();
});

describe("selectOpenApiProjects", () => {
  it("merges workspace and configured projects, dropping duplicates", () => {
    const rows = selectOpenApiProjects(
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
    const rows = selectOpenApiProjects([WS_A, WS_B, WS_C], []);

    expect(rows.map((row) => row.cwd)).toEqual(["/ws/b", "/ws/c", "/ws/a"]);
  });

  it("appends config-only projects after workspace projects", () => {
    const rows = selectOpenApiProjects(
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
    const rows = selectOpenApiProjects([WS_A], []);

    expect(rows).toEqual([{ cwd: "/ws/a", lastUsed: WS_A.lastUsed, enabled: false }]);
  });
});

describe("openApiPanel default selection", () => {
  it("selects the current session project when it is in the list", () => {
    const rows = selectOpenApiProjects([WS_A, WS_B], []);

    openApiPanel.init(rows, "/ws/a");

    expect(openApiPanel.get().selectedCwd).toBe("/ws/a");
  });

  it("falls back to the first project when the current cwd is absent", () => {
    const rows = selectOpenApiProjects([WS_A, WS_B], []);

    openApiPanel.init(rows, "/somewhere/else");

    expect(openApiPanel.get().selectedCwd).toBe("/ws/b");
  });

  it("falls back to the configured project when no workspace exists", () => {
    const rows = selectOpenApiProjects([], [{ cwd: "/cfg/x", enabled: true }]);

    openApiPanel.init(rows, "/cfg/other");

    expect(openApiPanel.get().selectedCwd).toBe("/cfg/x");
  });

  it("keeps the user's selection when init runs again for a cwd change", () => {
    const rows = selectOpenApiProjects([WS_A, WS_B], []);

    openApiPanel.init(rows, null);
    openApiPanel.select("/ws/a");
    openApiPanel.init(rows, "/ws/b");

    expect(openApiPanel.get().selectedCwd).toBe("/ws/a");
  });

  it("falls back to the current cwd when the selection is no longer in the list", () => {
    const rows = selectOpenApiProjects([WS_A, WS_B], []);

    openApiPanel.init(rows, null);
    openApiPanel.select("/ws/gone");
    openApiPanel.init(rows, "/ws/b");

    expect(openApiPanel.get().selectedCwd).toBe("/ws/b");
  });
});

describe("openApiPanel selection", () => {
  it("keeps a disabled configured project selectable", () => {
    const rows = selectOpenApiProjects([], [{ cwd: "/cfg/off", enabled: false }]);

    openApiPanel.init(rows, null);
    openApiPanel.select("/cfg/off");

    expect(openApiPanel.get().selectedCwd).toBe("/cfg/off");
  });
});

const CONFIG_SAVED: OpenApiExecutionConfig = {
  model: null,
  toolNames: null,
  permissionMode: "full_access",
  thinkingLevel: null,
};

describe("openApiPanel dirty drafts", () => {
  const CONFIG: OpenApiExecutionConfig = {
    model: null,
    toolNames: null,
    permissionMode: "full_access",
    thinkingLevel: null,
  };

  it("reports dirty only while a draft differs from its saved value", () => {
    expect(selectOpenApiPanelDirty(openApiPanel.get())).toBe(false);

    openApiPanel.setDraft("/ws/a", { ...CONFIG, toolNames: ["read"] });
    expect(selectOpenApiPanelDirty(openApiPanel.get())).toBe(true);

    openApiPanel.markSaved("/ws/a", { ...CONFIG, toolNames: ["read"] });
    expect(selectOpenApiPanelDirty(openApiPanel.get())).toBe(false);
  });

  it("keeps drafts per project when switching selection", () => {
    openApiPanel.setDraft("/ws/a", { ...CONFIG, toolNames: ["read"] });
    openApiPanel.setDraft("/ws/b", { ...CONFIG, toolNames: ["edit"] });

    const state = openApiPanel.get();
    expect(state.drafts["/ws/a"].draft.toolNames).toEqual(["read"]);
    expect(state.drafts["/ws/b"].draft.toolNames).toEqual(["edit"]);
    expect(selectOpenApiPanelDirty(state)).toBe(true);
  });

  it("a freshly seeded draft matching the saved config is not dirty", () => {
    openApiPanel.setDraft("/ws/a", { ...CONFIG_SAVED, toolNames: null }, { ...CONFIG_SAVED, toolNames: null });

    expect(selectOpenApiPanelDirty(openApiPanel.get())).toBe(false);

    openApiPanel.setDraft("/ws/a", { ...CONFIG_SAVED, toolNames: ["read"] });
    expect(selectOpenApiPanelDirty(openApiPanel.get())).toBe(true);
  });

  it("is clean again after saving every touched project", () => {
    openApiPanel.setDraft("/ws/a", { ...CONFIG, toolNames: ["read"] });
    openApiPanel.setDraft("/ws/b", { ...CONFIG, toolNames: ["edit"] });
    openApiPanel.markSaved("/ws/b", { ...CONFIG, toolNames: ["edit"] });

    expect(selectOpenApiPanelDirty(openApiPanel.get())).toBe(true);

    openApiPanel.markSaved("/ws/a", { ...CONFIG, toolNames: ["read"] });
    expect(selectOpenApiPanelDirty(openApiPanel.get())).toBe(false);
  });
});

describe("openApiPanel main-view leave guard", () => {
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
    openApiPanel.setDraft("/ws/a", { ...CONFIG_SAVED, toolNames: null });
    openApiPanel.markSaved("/ws/a", { ...CONFIG_SAVED, toolNames: null });
    const confirmAsked = setConfirm(true);

    const allowed = await requestMainViewLeave({ view: "openApi", intent: "switch_main_view" });

    expect(allowed).toBe(true);
    expect(confirmAsked()).toBe(false);
  });

  it("blocks leaving while a draft is dirty and confirm is cancelled, keeping the draft", async () => {
    openApiPanel.setDraft("/ws/a", { ...CONFIG_SAVED, toolNames: ["read"] });
    setConfirm(false);

    const allowed = await requestMainViewLeave({ view: "openApi", intent: "switch_main_view" });

    expect(allowed).toBe(false);
    expect(openApiPanel.get().drafts["/ws/a"].draft.toolNames).toEqual(["read"]);
  });

  it("discards drafts once the leave is confirmed", async () => {
    openApiPanel.setDraft("/ws/a", { ...CONFIG_SAVED, toolNames: ["read"] });
    setConfirm(true);

    const allowed = await requestMainViewLeave({ view: "openApi", intent: "switch_main_view" });

    expect(allowed).toBe(true);
    expect(openApiPanel.get().drafts).toEqual({});
    expect(selectOpenApiPanelDirty(openApiPanel.get())).toBe(false);
  });
});

describe("openApiPanel credential sync", () => {
  it("marks a project enabled in the left column right after enabling", () => {
    openApiPanel.init(selectOpenApiProjects([WS_A, WS_B], []), null);

    openApiPanel.setEnabled("/ws/a", true);

    const row = openApiPanel.get().rows.find((r) => r.cwd === "/ws/a");
    expect(row?.enabled).toBe(true);
  });

  it("keeps a disabled project in the list with the indicator off", () => {
    openApiPanel.init(selectOpenApiProjects([], [{ cwd: "/ws/a", enabled: true }]), null);

    openApiPanel.setEnabled("/ws/a", false);

    const row = openApiPanel.get().rows.find((r) => r.cwd === "/ws/a");
    expect(row?.enabled).toBe(false);
    expect(openApiPanel.get().rows.map((r) => r.cwd)).toContain("/ws/a");
  });
});
