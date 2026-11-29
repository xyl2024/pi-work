export interface McpServerRow {
  id: string;
  name: string;
  description: string;
}

export function filterMcpServers<T extends McpServerRow>(servers: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [...servers];
  return servers.filter(
    (server) =>
      server.name.toLowerCase().includes(needle) ||
        server.description.toLowerCase().includes(needle),
  );
}
