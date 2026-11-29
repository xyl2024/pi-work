export type McpServerType = "remote" | "local";

export interface McpRemoteServerInput {
  name: string;
  type: "remote";
  url: string;
  bearerToken: string | null;
  headers: Record<string, string>;
}

export interface McpLocalServerInput {
  name: string;
  type: "local";
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string | null;
}

export type McpServerInput = McpRemoteServerInput | McpLocalServerInput;

export type McpServerConfig = McpServerInput & { id: string };

export interface McpServersFile {
  servers: McpServerConfig[];
}

export type McpServerValidation =
  | { ok: true; value: McpServerInput }
  | { ok: false; error: string };

export interface McpConnectionState {
  id: string;
  connected: boolean;
  error: string | null;
  toolCount: number | null;
}

export interface McpToolInfo {
  name: string;
  description: string | null;
  inputSchema: unknown;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface McpServerFormValues {
  serverType: "remote" | "local";
  name: string;
  url: string;
  bearerToken: string;
  headersText: string;
  command: string;
  argsText: string;
  envText: string;
  cwd: string;
}

export type McpFormParse =
  | { ok: true; value: McpServerInput }
  | { ok: false; error: string };

function parseName(name: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = name.trim();
  if (trimmed === "") return { ok: false, error: "name is required" };
  return { ok: true, value: trimmed };
}

function parseHeadersText(headersText: string): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  const headers: Record<string, string> = {};
  for (const line of headersText.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    const separator = trimmed.indexOf(":") === -1 ? trimmed.indexOf("=") : trimmed.indexOf(":");
    if (separator === -1) {
      return { ok: false, error: `header line must be "Key: value": ${trimmed}` };
    }
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim();
    if (!key || !value) {
      return { ok: false, error: `header line must be "Key: value": ${trimmed}` };
    }
    headers[key] = value;
  }
  return { ok: true, value: headers };
}

function parseLines(value: string): string[] {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function parseEnvText(envText: string): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  const env: Record<string, string> = {};
  for (const line of parseLines(envText)) {
    const separator = line.indexOf("=");
    const key = separator === -1 ? "" : line.slice(0, separator).trim();
    const value = separator === -1 ? "" : line.slice(separator + 1).trim();
    if (!key) {
      return { ok: false, error: `env line must be "KEY=VALUE": ${line}` };
    }
    env[key] = value;
  }
  return { ok: true, value: env };
}

export function mcpInputFromForm(values: McpServerFormValues): McpFormParse {
  const name = parseName(values.name);
  if (!name.ok) return name;
  if (values.serverType === "local") {
    const command = values.command.trim();
    if (command === "") return { ok: false, error: "command is required" };
    const env = parseEnvText(values.envText);
    if (!env.ok) return env;
    const cwd = values.cwd.trim();
    return {
      ok: true,
      value: {
        name: name.value,
        type: "local",
        command,
        args: parseLines(values.argsText),
        env: env.value,
        cwd: cwd === "" ? null : cwd,
      },
    };
  }
  const url = values.url.trim();
  if (!/^https?:\/\//.test(url)) {
    return { ok: false, error: "url must start with http:// or https://" };
  }
  const headers = parseHeadersText(values.headersText);
  if (!headers.ok) return headers;
  const bearerToken = values.bearerToken.trim();
  return {
    ok: true,
    value: {
      name: name.value,
      type: "remote",
      url,
      bearerToken: bearerToken === "" ? null : bearerToken,
      headers: headers.value,
    },
  };
}

function validateLocalInput(input: Record<string, unknown>): McpServerValidation {
  const { name, command, args, env, cwd } = input;
  if (typeof name !== "string" || name.trim() === "") {
    return { ok: false, error: "name is required" };
  }
  if (typeof command !== "string" || command.trim() === "") {
    return { ok: false, error: "command is required" };
  }
  if (args !== undefined && (!Array.isArray(args) || args.some((arg) => typeof arg !== "string"))) {
    return { ok: false, error: "args must be an array of strings" };
  }
  if (env !== undefined && env !== null) {
    if (!isRecord(env) || Object.values(env).some((v) => typeof v !== "string")) {
      return { ok: false, error: "env must be an object of string values" };
    }
  }
  if (cwd !== undefined && cwd !== null && typeof cwd !== "string") {
    return { ok: false, error: "cwd must be a string" };
  }
  return {
    ok: true,
    value: {
      name: name.trim(),
      type: "local",
      command: command.trim(),
      args: args === undefined ? [] : (args as string[]),
      env: env === undefined || env === null ? {} : (env as Record<string, string>),
      cwd: typeof cwd === "string" && cwd.trim() !== "" ? cwd.trim() : null,
    },
  };
}

function validateRemoteInput(input: Record<string, unknown>): McpServerValidation {
  const { name, url, bearerToken, headers } = input;
  if (typeof name !== "string" || name.trim() === "") {
    return { ok: false, error: "name is required" };
  }
  if (typeof url !== "string" || !/^https?:\/\//.test(url)) {
    return { ok: false, error: "url must start with http:// or https://" };
  }
  if (bearerToken !== undefined && bearerToken !== null && typeof bearerToken !== "string") {
    return { ok: false, error: "bearerToken must be a string" };
  }
  if (headers !== undefined && headers !== null) {
    if (!isRecord(headers) || Object.values(headers).some((v) => typeof v !== "string")) {
      return { ok: false, error: "headers must be an object of string values" };
    }
  }
  return {
    ok: true,
    value: {
      name: name.trim(),
      type: "remote",
      url,
      bearerToken: typeof bearerToken === "string" && bearerToken !== "" ? bearerToken : null,
      headers: headers === undefined || headers === null ? {} : (headers as Record<string, string>),
    },
  };
}

export function validateMcpServerInput(input: unknown): McpServerValidation {
  if (!isRecord(input)) return { ok: false, error: "request body must be an object" };
  if (input.type === "local") return validateLocalInput(input);
  return validateRemoteInput(input);
}
