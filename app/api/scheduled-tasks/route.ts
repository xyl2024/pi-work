import { NextResponse } from "next/server";
import { createLogger, elapsedMs } from "@/lib/server/logger";
import { schedulerCapability as capability } from "@/lib/server/scheduler/capability";
import { schedulerErrorResponse } from "@/lib/server/scheduler/http";
import type { CreateTaskInput, UpdateTaskInput } from "@/lib/server/scheduler/store";

const log = createLogger("api/scheduled-tasks");

export async function GET(req: Request) {
  const startedAt = Date.now();
  try {
    capability.adoptClientTimezone(req.headers.get("x-pi-work-timezone"));
    const tasks = capability.listTasks();
    log.info("tasks listed", { count: tasks.length, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ tasks });
  } catch (error) {
    log.error("tasks list failed", { error, durationMs: elapsedMs(startedAt) });
    return schedulerErrorResponse(error);
  }
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const body = (await req.json()) as Partial<CreateTaskInput>;
    const task = capability.createTask({
      name: body.name as string,
      cron: body.cron as string,
      cwd: body.cwd as string,
      prompt: body.prompt as string,
      enabled: body.enabled,
      provider: body.provider,
      modelId: body.modelId,
      thinkingLevel: body.thinkingLevel,
      toolNames: body.toolNames,
      permissionMode: body.permissionMode,
      maxLifetimeMs: body.maxLifetimeMs,
      timezone: body.timezone,
      notification: body.notification,
    });
    log.info("task created via api", { id: task.id, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ task });
  } catch (error) {
    log.error("task create failed", { error, durationMs: elapsedMs(startedAt) });
    return schedulerErrorResponse(error);
  }
}

export async function PATCH(req: Request) {
  const startedAt = Date.now();
  try {
    const body = (await req.json()) as Partial<UpdateTaskInput>;
    const task = capability.updateTask(body as UpdateTaskInput);
    log.info("task updated via api", { id: task.id, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ task });
  } catch (error) {
    log.error("task update failed", { error, durationMs: elapsedMs(startedAt) });
    return schedulerErrorResponse(error);
  }
}

export async function DELETE(req: Request) {
  const startedAt = Date.now();
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "id query param is required" }, { status: 400 });
    }
    capability.deleteTask(id);
    log.info("task deleted via api", { id, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ success: true });
  } catch (error) {
    log.error("task delete failed", { error, durationMs: elapsedMs(startedAt) });
    return schedulerErrorResponse(error);
  }
}
