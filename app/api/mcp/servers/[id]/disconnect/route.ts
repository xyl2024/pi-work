import { NextResponse } from "next/server";
import { readMcpServers } from "@/lib/server/mcp-store";
import { disconnectMcpServer } from "@/lib/server/mcp-connections";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!readMcpServers().some((entry) => entry.id === id)) {
    return NextResponse.json({ error: "server not found" }, { status: 404 });
  }
  await disconnectMcpServer(id);
  return NextResponse.json({ connected: false, error: null });
}
