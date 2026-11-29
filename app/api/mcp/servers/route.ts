import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { validateMcpServerInput, type McpServerConfig } from "@/lib/shared/mcp";
import { readMcpServers, writeMcpServers } from "@/lib/server/mcp-store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ servers: readMcpServers() });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => undefined);
  const validated = validateMcpServerInput(body);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const server: McpServerConfig = { id: randomBytes(8).toString("hex"), ...validated.value };
  try {
    const servers = readMcpServers();
    servers.push(server);
    writeMcpServers(servers);
    return NextResponse.json({ server });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
