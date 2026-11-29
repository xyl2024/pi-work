import { NextResponse } from "next/server";
import { readMcpServers } from "@/lib/server/mcp-store";
import { mcpTools } from "@/lib/server/mcp-connections";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!readMcpServers().some((entry) => entry.id === id)) {
    return NextResponse.json({ error: "server not found" }, { status: 404 });
  }
  const tools = mcpTools(id);
  if (tools === null) {
    return NextResponse.json({ error: "server is not connected" }, { status: 409 });
  }
  return NextResponse.json({ tools });
}
