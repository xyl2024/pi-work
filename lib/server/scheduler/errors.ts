export const SCHEDULER_ERROR_CODES = ["validation", "not_found", "name_exists"] as const;

export type SchedulerErrorCode = (typeof SCHEDULER_ERROR_CODES)[number];

export class SchedulerCapabilityError extends Error {
  readonly code: SchedulerErrorCode;
  readonly field?: string;

  constructor(code: SchedulerErrorCode, message: string, field?: string) {
    super(message);
    this.name = "SchedulerCapabilityError";
    this.code = code;
    this.field = field;
  }
}
