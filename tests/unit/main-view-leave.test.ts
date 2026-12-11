import { describe, expect, it } from "vitest";
import { ZH_TRANSLATIONS } from "@/lib/shared/i18n-dict";
import {
  MAIN_VIEW_LEAVE_CONFIRM,
  MAIN_VIEW_LEAVE_SCOPE,
  SWITCHING_INTENTS,
  guardsMainViewLeave,
  mainViewLeaveScope,
  selectMainViewLeaveConfirm,
  shouldConfirmMainViewLeave,
} from "@/lib/shared/main-view-leave";

describe("selectMainViewLeaveConfirm", () => {
  it("lets a clean view go without asking", () => {
    for (const intent of SWITCHING_INTENTS) {
      expect(selectMainViewLeaveConfirm({ intent, dirty: false })).toBeNull();
    }
  });

  it("asks the same confirmation for leaving and for switching to another main view", () => {
    for (const intent of SWITCHING_INTENTS) {
      expect(selectMainViewLeaveConfirm({ intent, dirty: true })).toEqual(MAIN_VIEW_LEAVE_CONFIRM);
    }
  });

  it("never asks when a secondary page goes back inside the view", () => {
    expect(selectMainViewLeaveConfirm({ intent: "back_to_browse", dirty: true })).toBeNull();
  });

  it("labels the confirm button Leave, not Discard or Close", () => {
    expect(MAIN_VIEW_LEAVE_CONFIRM.confirmLabelKey).toBe("Leave");
  });

  it("covers both draft loss and in-flight work in one wording", () => {
    expect(MAIN_VIEW_LEAVE_CONFIRM.titleKey).toBe("Leave while work is in progress?");
    expect(MAIN_VIEW_LEAVE_CONFIRM.descriptionKey).toContain("Unsaved changes will be lost");
    expect(MAIN_VIEW_LEAVE_CONFIRM.descriptionKey).toContain("keep running in the background");
  });

  it("has Chinese copy for every line of the prompt", () => {
    const dict = ZH_TRANSLATIONS as Record<string, string>;
    expect(dict[MAIN_VIEW_LEAVE_CONFIRM.titleKey]).toBeTruthy();
    expect(dict[MAIN_VIEW_LEAVE_CONFIRM.descriptionKey]).toBeTruthy();
    expect(dict[MAIN_VIEW_LEAVE_CONFIRM.confirmLabelKey]).toBeTruthy();
  });
});

describe("selectMainViewLeaveConfirm change count", () => {
  it("quantifies the changes that would be discarded", () => {
    const confirm = selectMainViewLeaveConfirm({ intent: "leave_main_view", dirty: true, changeCount: 3 });

    expect(confirm).not.toBeNull();
    expect(confirm?.titleKey).toBe(MAIN_VIEW_LEAVE_CONFIRM.titleKey);
    expect(confirm?.confirmLabelKey).toBe("Leave");
    expect(confirm?.descriptionKey).toContain("{n}");
    expect(confirm?.params).toEqual({ n: 3 });
  });

  it("keeps the generic wording when only a login is running", () => {
    expect(selectMainViewLeaveConfirm({ intent: "leave_main_view", dirty: true, changeCount: 0 })).toEqual(
      MAIN_VIEW_LEAVE_CONFIRM,
    );
  });

  it("has Chinese copy for the quantified wording", () => {
    const confirm = selectMainViewLeaveConfirm({ intent: "leave_main_view", dirty: true, changeCount: 2 });
    const dict = ZH_TRANSLATIONS as Record<string, string>;
    expect(dict[confirm?.descriptionKey ?? ""]).toContain("{n}");
  });
});

describe("the four leave intents", () => {
  it("gives every intent one of the four scopes", () => {
    expect(mainViewLeaveScope("leave_main_view")).toBe("leave_view");
    expect(mainViewLeaveScope("switch_main_view")).toBe("switch_view");
    expect(mainViewLeaveScope("select_object")).toBe("switch_object");
    expect(mainViewLeaveScope("new_object")).toBe("switch_object");
    expect(mainViewLeaveScope("back_to_browse")).toBe("back_page");
  });

  it("keeps the scheduler's own wording mapped to the generic scopes", () => {
    expect(mainViewLeaveScope("select_task")).toBe(mainViewLeaveScope("select_object"));
    expect(mainViewLeaveScope("new_task")).toBe(mainViewLeaveScope("new_object"));
  });

  it("covers every intent without a fallback", () => {
    for (const intent of Object.keys(MAIN_VIEW_LEAVE_SCOPE)) {
      expect(mainViewLeaveScope(intent as keyof typeof MAIN_VIEW_LEAVE_SCOPE)).toBeTruthy();
    }
  });

  it("guards leaving, switching views and switching objects inside the view", () => {
    expect(guardsMainViewLeave("leave_main_view")).toBe(true);
    expect(guardsMainViewLeave("switch_main_view")).toBe(true);
    expect(guardsMainViewLeave("select_object")).toBe(true);
    expect(guardsMainViewLeave("new_object")).toBe(true);
    expect(guardsMainViewLeave("select_task")).toBe(true);
    expect(guardsMainViewLeave("new_task")).toBe(true);
  });

  it("never stands in the way of a secondary page going back", () => {
    expect(guardsMainViewLeave("back_to_browse")).toBe(false);
  });
});

describe("shouldConfirmMainViewLeave", () => {
  it("asks whenever the view reports a dirty draft under a guarded intent", () => {
    expect(shouldConfirmMainViewLeave({ intent: "leave_main_view", dirty: true })).toBe(true);
    expect(shouldConfirmMainViewLeave({ intent: "switch_main_view", dirty: true })).toBe(true);
    expect(shouldConfirmMainViewLeave({ intent: "select_task", dirty: true })).toBe(true);
    expect(shouldConfirmMainViewLeave({ intent: "new_task", dirty: true })).toBe(true);
  });

  it("asks nothing from a clean view", () => {
    expect(shouldConfirmMainViewLeave({ intent: "switch_main_view", dirty: false })).toBe(false);
    expect(shouldConfirmMainViewLeave({ intent: "back_to_browse", dirty: false })).toBe(false);
  });

  it("asks nothing when the view is only stepping back a page", () => {
    expect(shouldConfirmMainViewLeave({ intent: "back_to_browse", dirty: true })).toBe(false);
  });

  it("agrees with the confirmation the dialog shows", () => {
    for (const intent of Object.keys(MAIN_VIEW_LEAVE_SCOPE) as Array<keyof typeof MAIN_VIEW_LEAVE_SCOPE>) {
      const confirm = selectMainViewLeaveConfirm({ intent, dirty: true });
      expect(confirm !== null).toBe(shouldConfirmMainViewLeave({ intent, dirty: true }));
    }
  });
});
