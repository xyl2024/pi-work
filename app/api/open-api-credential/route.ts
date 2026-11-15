import { NextRequest, NextResponse } from "next/server";
import {
  disableOpenApiToken,
  enableOpenApiEntry,
  readOpenApiEntry,
  resetOpenApiToken,
} from "@/lib/server/open-api/credentials";

function entryBody(cwd: string): { enabled: boolean; token: string | null } {
  const entry = readOpenApiEntry(cwd);
  return {
    enabled: entry?.enabled ?? false,
    token: entry?.enabled ? entry.token : null,
  };
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const cwd = req.nextUrl.searchParams.get("cwd");
  if (!cwd) return NextResponse.json({}, { status: 400 });
  return NextResponse.json(entryBody(cwd));
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: { cwd?: unknown; action?: unknown };
  try {
    body = (await req.json()) as { cwd?: unknown; action?: unknown };
  } catch {
    return NextResponse.json({}, { status: 400 });
  }
  const cwd = typeof body.cwd === "string" ? body.cwd : null;
  const action = body.action;
  if (!cwd || (action !== "enable" && action !== "reset" && action !== "disable")) {
    return NextResponse.json({}, { status: 400 });
  }
  if (action === "enable") enableOpenApiEntry(cwd);
  else if (action === "reset") resetOpenApiToken(cwd);
  else disableOpenApiToken(cwd);
  return NextResponse.json(entryBody(cwd));
}
