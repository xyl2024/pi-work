import { writeFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const exitMarker = process.env.FIXTURE_EXIT_MARKER;
if (exitMarker !== undefined) {
  process.on("exit", () => writeFileSync(exitMarker, "exited"));
}

const server = new McpServer({ name: "stdio-fixture", version: "1.0.0" });
server.registerTool(
  "echo",
  {
    description: "Echo back the given message",
    inputSchema: { message: z.string() },
  },
  async ({ message }) => ({ content: [{ type: "text", text: message }] }),
);
server.registerTool(
  "ping",
  {
    description: "Always replies pong",
    inputSchema: {},
  },
  async () => ({ content: [{ type: "text", text: "pong" }] }),
);
await server.connect(new StdioServerTransport());
