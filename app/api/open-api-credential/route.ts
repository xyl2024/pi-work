import { NextRequest, NextResponse } from "next/server";
import {
  disableOpenApiToken,
  enableOpenApiEntry,
  listOpenApiEntries,
  readOpenApiEntry,
  readOpenApiExecutionConfig,
  resetOpenApiToken,
  saveOpenApiExecutionConfig,
} from "@/lib/server/open-api/credentials";
import { activeOpenApiSession, terminateOpenApiSession, type OpenApiActiveSessionSnapshot } from "@/lib/server/open-api/open-api-service";
import { SchedulerValidationError } from "@/lib/server/scheduler/store";

function entryBody(cwd: string): {
  enabled: boolean;
  token: string | null;
  executionConfig: ReturnType<typeof readOpenApiExecutionConfig>;
  session: OpenApiActiveSessionSnapshot | null;
} {
  const entry = readOpenApiEntry(cwd);
  return {
    enabled: entry?.enabled ?? false,
    token: entry?.enabled ? entry.token : null,
    executionConfig: readOpenApiExecutionConfig(cwd),
    session: activeOpenApiSession(cwd),
  };
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const cwd = req.nextUrl.searchParams.get("cwd");
  if (!cwd) return NextResponse.json({ entries: listOpenApiEntries() });
  return NextResponse.json(entryBody(cwd));
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: { cwd?: unknown; action?: unknown; config?: unknown };
  try {
    body = (await req.json()) as { cwd?: unknown; action?: unknown; config?: unknown };
  } catch {
    return NextResponse.json({}, { status: 400 });
  }
  const cwd = typeof body.cwd === "string" ? body.cwd : null;
  const action = body.action;
  if (!cwd) return NextResponse.json({}, { status: 400 });

  if (action === "saveConfig") {
    try {
      const { changed } = saveOpenApiExecutionConfig(cwd, body.config);
      if (changed) terminateOpenApiSession(cwd);
    } catch (err) {
      if (err instanceof SchedulerValidationError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }
    return NextResponse.json(entryBody(cwd));
  }

  if (action === "resetSession") terminateOpenApiSession(cwd);
  else if (action === "enable") enableOpenApiEntry(cwd);
  else if (action === "reset") resetOpenApiToken(cwd);
  else if (action === "disable") disableOpenApiToken(cwd);
  else return NextResponse.json({}, { status: 400 });
  return NextResponse.json(entryBody(cwd));
}
