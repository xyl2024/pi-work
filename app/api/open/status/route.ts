import { NextResponse, type NextRequest } from "next/server";
import { resolveBearerCwd } from "@/lib/server/open-api/credentials";

export async function GET(req: NextRequest) {
  const cwd = resolveBearerCwd(req);
  if (!cwd) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ cwd });
}
