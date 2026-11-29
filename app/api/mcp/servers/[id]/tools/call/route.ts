import { NextResponse } from "next/server";
import { readMcpServers } from "@/lib/server/mcp-store";
import { callMcpTool, McpToolCallError, mcpTools } from "@/lib/server/mcp-connections";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!readMcpServers().some((entry) => entry.id === id)) {
    return NextResponse.json({ error: "server not found" }, { status: 404 });
  }
  if (mcpTools(id) === null) {
    return NextResponse.json({ error: "server is not connected" }, { status: 409 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const name = typeof (body as { name?: unknown })?.name === "string" ? (body as { name: string }).name : null;
  if (name === null || name === "") {
    return NextResponse.json({ error: "tool name is required" }, { status: 400 });
  }
  const args = (body as { args?: unknown }).args ?? {};
  try {
    const result = await callMcpTool(id, name, args);
    return NextResponse.json({ result });
  } catch (error) {
    const message = error instanceof McpToolCallError ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
