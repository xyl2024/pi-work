import { reschedule as rescheduleLoop } from "./loop";
import { readSchedulerOptions, type SchedulerOptions, type SchedulerOptionsDeps, type SchedulerOptionsInput } from "./options";
import { runTask } from "./runner";
import { createProposalStore, type CommitProposalOptions, type CommitProposalResult, type ProposalKind, type ProposalPayloads, type ProposalTicket } from "./proposals";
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

export { SCHEDULER_ERROR_CODES, SchedulerCapabilityError, type SchedulerErrorCode } from "./errors";
export { PROPOSAL_KINDS, PROPOSAL_TTL_MS, type ProposalKind, type ProposalTicket } from "./proposals";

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
  getOptions(input?: SchedulerOptionsInput): Promise<SchedulerOptions>;
  proposeChange<K extends ProposalKind>(kind: K, payload: ProposalPayloads[K]): Promise<ProposalTicket>;
  commitProposal(proposeId: string, options: CommitProposalOptions): CommitProposalResult;
}

export interface SchedulerCapabilityHooks {
  reschedule?: () => void;
  launchRun?: (task: ScheduledTask, runId: string) => void;
  now?: () => number;
  options?: SchedulerOptionsDeps;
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

  const proposals = createProposalStore({
    getTask: (id) => guard(() => getTaskInStore(id)),
    listTasks: () => guard(() => listTasksInStore()),
    createTask,
    updateTask,
    deleteTask,
    runNow,
    setEnabled,
    now,
  });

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
    getOptions(input) {
      return readSchedulerOptions(input, hooks.options);
    },
    proposeChange: (kind, payload) => proposals.propose(kind, payload),
    commitProposal: (proposeId, options) => proposals.commit(proposeId, options),
  };
}

export const schedulerCapability: SchedulerCapability = createSchedulerCapability();
