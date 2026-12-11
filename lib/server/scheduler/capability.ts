import {
  applyChange as applyChangeInChanges,
  type ChangeDeps,
  type ChangeKind,
  type ChangePayloads,
  type ChangeResult,
} from "./changes";
import { reschedule as rescheduleLoop } from "./loop";
import {
  readModelCatalog,
  readToolCatalog,
  readWorkspaceCatalog,
  type SchedulerCatalogDeps,
  type SchedulerModelCatalog,
  type SchedulerToolOption,
  type SchedulerWorkspaceCatalog,
} from "./options";
import { runTask } from "./runner";
import {
  adoptLegacyTaskTimezone,
  createTask as createTaskInStore,
  deleteTask as deleteTaskInStore,
  getTask as getTaskInStore,
  listRuns as listRunsInStore,
  listTasks as listTasksInStore,
  recordRunStart,
  SchedulerNotFoundError,
  SchedulerValidationError,
  updateTask as updateTaskInStore,
  type CreateTaskInput,
  type ScheduledTask,
  type TaskRun,
  type UpdateTaskInput,
} from "./store";

export { CHANGE_KINDS, type ChangeKind, type ChangePayloads, type ChangeResult } from "./changes";
export { SCHEDULER_ERROR_CODES, SchedulerCapabilityError, type SchedulerErrorCode } from "./errors";

import { SchedulerCapabilityError } from "./errors";

export interface SchedulerCapability {
  listTasks(): ScheduledTask[];
  getTask(id: string): ScheduledTask | null;
  listRuns(taskId: string, limit?: number): TaskRun[];
  createTask(input: CreateTaskInput): ScheduledTask;
  updateTask(input: UpdateTaskInput): ScheduledTask;
  deleteTask(id: string): void;
  runNow(id: string): { runId: string };
  setEnabled(id: string, enabled: boolean): ScheduledTask;
  adoptClientTimezone(timezone: string | null): boolean;
  listModels(): Promise<{ catalog: SchedulerModelCatalog; error: string | null }>;
  listWorkspaces(): Promise<SchedulerWorkspaceCatalog>;
  listTools(cwd: string): Promise<{ tools: SchedulerToolOption[]; error: string | null }>;
  applyChange<K extends ChangeKind>(kind: K, payload: ChangePayloads[K], sessionId: string): Promise<ChangeResult>;
}

export interface SchedulerCapabilityHooks {
  reschedule?: () => void;
  launchRun?: (task: ScheduledTask, runId: string) => void;
  now?: () => number;
  catalog?: SchedulerCatalogDeps;
}

function notFound(id: string): SchedulerCapabilityError {
  return new SchedulerCapabilityError("not_found", new SchedulerNotFoundError(id).message);
}

function asCapabilityError(error: unknown): unknown {
  if (error instanceof SchedulerValidationError) {
    return new SchedulerCapabilityError("validation", error.message, error.field);
  }
  if (error instanceof SchedulerNotFoundError) {
    return new SchedulerCapabilityError("not_found", error.message);
  }
  return error;
}

function guard<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw asCapabilityError(error);
  }
}

export function createSchedulerCapability(hooks: SchedulerCapabilityHooks = {}): SchedulerCapability {
  const reschedule = hooks.reschedule ?? rescheduleLoop;
  const launchRun = hooks.launchRun ?? ((task: ScheduledTask, runId: string) => void runTask(task, runId));
  const now = hooks.now ?? (() => Date.now());

  const createTask: SchedulerCapability["createTask"] = (input) => {
    const task = guard(() => createTaskInStore(input));
    reschedule();
    return task;
  };

  const updateTask: SchedulerCapability["updateTask"] = (input) => {
    if (typeof input.id !== "string" || !input.id) {
      throw new SchedulerCapabilityError("validation", "id is required");
    }
    const task = guard(() => updateTaskInStore(input));
    reschedule();
    return task;
  };

  const deleteTask: SchedulerCapability["deleteTask"] = (id) => {
    guard(() => deleteTaskInStore(id));
    reschedule();
  };

  const runNow: SchedulerCapability["runNow"] = (id) => {
    const task = guard(() => getTaskInStore(id));
    if (!task) throw notFound(id);
    const run = guard(() => recordRunStart(task.id));
    launchRun(task, run.id);
    return { runId: run.id };
  };

  const setEnabled: SchedulerCapability["setEnabled"] = (id, enabled) => updateTask({ id, enabled });

  const changeDeps: ChangeDeps = {
    getTask: (id) => guard(() => getTaskInStore(id)),
    listTasks: () => guard(() => listTasksInStore()),
    createTask,
    updateTask,
    deleteTask,
    runNow,
    setEnabled,
    now,
  };

  return {
    listTasks() {
      return guard(() => listTasksInStore());
    },
    getTask(id) {
      return guard(() => getTaskInStore(id));
    },
    listRuns(taskId, limit) {
      if (!guard(() => getTaskInStore(taskId))) throw notFound(taskId);
      return guard(() => listRunsInStore(taskId, limit));
    },
    createTask,
    updateTask,
    deleteTask,
    runNow,
    setEnabled,
    adoptClientTimezone(timezone) {
      const repaired = guard(() => adoptLegacyTaskTimezone(timezone));
      if (repaired) reschedule();
      return repaired;
    },
    listModels() {
      return readModelCatalog(hooks.catalog);
    },
    listWorkspaces() {
      return readWorkspaceCatalog(hooks.catalog);
    },
    listTools(cwd) {
      return readToolCatalog(cwd, hooks.catalog);
    },
    applyChange: (kind, payload, sessionId) => applyChangeInChanges(changeDeps, sessionId, kind, payload),
  };
}

export const schedulerCapability: SchedulerCapability = createSchedulerCapability();
