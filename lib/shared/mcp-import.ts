import type { McpServerInput } from "./mcp";

export type McpImportResult =
  | { ok: true; servers: McpServerInput[] }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeEntry(
  name: string,
  entry: unknown,
): { ok: true; value: McpServerInput } | { ok: false; error: string } {
  if (!isRecord(entry)) return { ok: false, error: `"${name}" is not an object` };
  if (typeof entry.command === "string") {
    if (entry.command.trim() === "") {
      return { ok: false, error: `"${name}" has an empty command` };
    }
    if (entry.args !== undefined && (!Array.isArray(entry.args) || entry.args.some((arg) => typeof arg !== "string"))) {
      return { ok: false, error: `"${name}" args must be an array of strings` };
    }
    if (entry.env !== undefined && entry.env !== null) {
      if (!isRecord(entry.env) || Object.values(entry.env).some((v) => typeof v !== "string")) {
        return { ok: false, error: `"${name}" env must be an object of string values` };
      }
    }
    const cwd = typeof entry.cwd === "string" && entry.cwd.trim() !== "" ? entry.cwd.trim() : null;
    return {
      ok: true,
      value: {
        name,
        type: "local",
        command: entry.command.trim(),
        args: entry.args === undefined ? [] : (entry.args as string[]),
        env: entry.env === undefined || entry.env === null ? {} : (entry.env as Record<string, string>),
        cwd,
      },
    };
  }
  if (entry.type === "sse") {
    return { ok: false, error: `"${name}" uses the deprecated sse transport` };
  }
  if (typeof entry.url !== "string" || !/^https?:\/\//.test(entry.url)) {
    return { ok: false, error: `"${name}" has no url starting with http:// or https://` };
  }
  const headers: Record<string, string> = {};
  if (entry.headers !== undefined && entry.headers !== null) {
    if (!isRecord(entry.headers)) return { ok: false, error: `"${name}" has invalid headers` };
    for (const [key, value] of Object.entries(entry.headers)) {
      if (typeof value !== "string") {
        return { ok: false, error: `"${name}" header "${key}" is not a string` };
      }
      headers[key] = value;
    }
  }
  const bearerToken = typeof entry.bearerToken === "string" && entry.bearerToken !== ""
    ? entry.bearerToken
    : null;
  return {
    ok: true,
    value: { name, type: "remote", url: entry.url, bearerToken, headers },
  };
}

export function importMcpServersJson(text: string): McpImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "The pasted text is not valid JSON" };
  }
  if (!isRecord(parsed) || !isRecord(parsed.mcpServers)) {
    return { ok: false, error: 'Expected a JSON object with an "mcpServers" key' };
  }
  const servers: McpServerInput[] = [];
  for (const [name, entry] of Object.entries(parsed.mcpServers)) {
    const normalized = normalizeEntry(name, entry);
    if (!normalized.ok) return { ok: false, error: normalized.error };
    servers.push(normalized.value);
  }
  return { ok: true, servers };
}
