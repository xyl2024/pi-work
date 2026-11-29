import type { McpServerConfig, McpServerInput } from "@/lib/shared/mcp";

async function requestJson<T>(res: Promise<Response>): Promise<T> {
  const response = await res;
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(typeof body.error === "string" ? body.error : `HTTP ${response.status}`);
  }
  return body as T;
}

export function fetchMcpServers(): Promise<{ servers: McpServerConfig[] }> {
  return requestJson(fetch("/api/mcp/servers"));
}

export function createMcpServer(input: McpServerInput): Promise<{ server: McpServerConfig }> {
  return requestJson(
    fetch("/api/mcp/servers", { method: "POST", body: JSON.stringify(input) }),
  );
}

export function updateMcpServer(
  id: string,
  input: McpServerInput,
): Promise<{ server: McpServerConfig }> {
  return requestJson(
    fetch(`/api/mcp/servers/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  );
}

export function deleteMcpServer(id: string): Promise<void> {
  return requestJson(fetch(`/api/mcp/servers/${id}`, { method: "DELETE" })).then(() => undefined);
}
