export type MainViewLeaveIntent =
  | "leave_main_view"
  | "switch_main_view"
  | "back_to_browse"
  | "select_object"
  | "new_object"
  | "discard_page_draft"
  | "select_task"
  | "new_task";

export interface MainViewLeaveConfirm {
  titleKey: string;
  descriptionKey: string;
  confirmLabelKey: string;
  params?: Record<string, string | number>;
}

export type MainViewLeaveScope = "leave_view" | "switch_view" | "switch_object" | "back_page";

export const MAIN_VIEW_LEAVE_SCOPE: Record<MainViewLeaveIntent, MainViewLeaveScope> = {
  leave_main_view: "leave_view",
  switch_main_view: "switch_view",
  select_object: "switch_object",
  new_object: "switch_object",
  select_task: "switch_object",
  new_task: "switch_object",
  discard_page_draft: "switch_object",
  back_to_browse: "back_page",
};

export const GUARDED_MAIN_VIEW_LEAVE_SCOPES: ReadonlySet<MainViewLeaveScope> = new Set([
  "leave_view",
  "switch_view",
  "switch_object",
]);

export function mainViewLeaveScope(intent: MainViewLeaveIntent): MainViewLeaveScope {
  return MAIN_VIEW_LEAVE_SCOPE[intent];
}

export function guardsMainViewLeave(intent: MainViewLeaveIntent): boolean {
  return GUARDED_MAIN_VIEW_LEAVE_SCOPES.has(mainViewLeaveScope(intent));
}

export function shouldConfirmMainViewLeave(conditions: { intent: MainViewLeaveIntent; dirty: boolean }): boolean {
  return conditions.dirty && guardsMainViewLeave(conditions.intent);
}

export const MAIN_VIEW_LEAVE_CONFIRM: MainViewLeaveConfirm = {
  titleKey: "Leave while work is in progress?",
  descriptionKey:
    "Unsaved changes will be lost. Work in progress will either stop or keep running in the background.",
  confirmLabelKey: "Leave",
};

export const MAIN_VIEW_LEAVE_CONFIRM_WITH_CHANGES: MainViewLeaveConfirm = {
  ...MAIN_VIEW_LEAVE_CONFIRM,
  descriptionKey:
    "Discard {n} unsaved changes. Work in progress will either stop or keep running in the background.",
};

export const SWITCHING_INTENTS: ReadonlySet<MainViewLeaveIntent> = new Set(
  (Object.keys(MAIN_VIEW_LEAVE_SCOPE) as MainViewLeaveIntent[]).filter(guardsMainViewLeave),
);

export function selectMainViewLeaveConfirm(conditions: {
  intent: MainViewLeaveIntent;
  dirty: boolean;
  changeCount?: number;
}): MainViewLeaveConfirm | null {
  if (!shouldConfirmMainViewLeave(conditions)) return null;
  const count = conditions.changeCount ?? 0;
  if (count <= 0) return MAIN_VIEW_LEAVE_CONFIRM;
  return { ...MAIN_VIEW_LEAVE_CONFIRM_WITH_CHANGES, params: { n: count } };
}
