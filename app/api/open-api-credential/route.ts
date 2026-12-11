import { NextRequest, NextResponse } from "next/server";
import {
  disableH5Entry,
  disableOpenApiToken,
  disableOpenManagementGate,
  enableH5Entry,
  enableOpenApiEntry,
  enableOpenManagementGate,
  listOpenApiEntries,
  readH5Config,
  readOpenApiEntry,
  readOpenApiExecutionConfig,
  resetH5Slug,
  resetOpenApiToken,
  saveH5Config,
  saveOpenApiExecutionConfig,
} from "@/lib/server/open-api/credentials";
import {
  activeOpenApiSession,
  terminateOpenApiSession,
  type OpenApiActiveSessionSnapshot,
} from "@/lib/server/open-api/open-api-service";
import { activeH5SessionCount } from "@/lib/server/open-management/h5-sessions";
import { terminateH5Sessions } from "@/lib/server/open-management/h5-service";
import { SchedulerValidationError } from "@/lib/server/scheduler/store";

function entryBody(cwd: string): {
  enabled: boolean;
  token: string | null;
  executionConfig: ReturnType<typeof readOpenApiExecutionConfig>;
  api: { enabled: boolean; executionConfig: ReturnType<typeof readOpenApiExecutionConfig> };
  h5: ReturnType<typeof readH5Config>;
  activeH5Sessions: number;
  session: OpenApiActiveSessionSnapshot | null;
} {
  const entry = readOpenApiEntry(cwd);
  const api = entry?.api ?? {
    enabled: false,
    executionConfig: readOpenApiExecutionConfig(cwd),
  };
  const h5 = readH5Config(cwd);
  return {
    enabled: entry?.enabled ?? false,
    token: entry?.enabled && entry.api.enabled ? entry.token : null,
    executionConfig: api.executionConfig,
    api,
    h5,
    activeH5Sessions: activeH5SessionCount(cwd),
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

  if (action === "saveH5Config") {
    try {
      const { changed } = saveH5Config(cwd, body.config);
      if (changed) terminateH5Sessions(cwd);
    } catch (err) {
      if (err instanceof SchedulerValidationError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }
    return NextResponse.json(entryBody(cwd));
  }

  if (action === "resetSession") terminateOpenApiSession(cwd);
  else if (action === "disconnectH5Sessions") terminateH5Sessions(cwd);
  else if (action === "enable") enableOpenApiEntry(cwd);
  else if (action === "reset") resetOpenApiToken(cwd);
  else if (action === "disable") disableOpenApiToken(cwd);
  else if (action === "enableH5") enableH5Entry(cwd);
  else if (action === "resetH5Slug") resetH5Slug(cwd);
  else if (action === "disableH5") disableH5Entry(cwd);
  else if (action === "enableAll") enableOpenManagementGate(cwd);
  else if (action === "disableAll") disableOpenManagementGate(cwd);
  else return NextResponse.json({}, { status: 400 });
  return NextResponse.json(entryBody(cwd));
}
