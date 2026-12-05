import { NextResponse } from "next/server";
import { SchedulerCapabilityError } from "./capability";

const STATUS_BY_CODE = {
  validation: 400,
  not_found: 404,
  name_exists: 409,
} as const;

export function schedulerErrorResponse(error: unknown): NextResponse {
  if (error instanceof SchedulerCapabilityError) {
    const body = error.field ? { error: error.message, field: error.field } : { error: error.message };
    return NextResponse.json(body, { status: STATUS_BY_CODE[error.code] });
  }
  return NextResponse.json({ error: String(error) }, { status: 500 });
}
