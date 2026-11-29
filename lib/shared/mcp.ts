export type McpServerType = "remote";

export interface McpServerConfig {
  id: string;
  name: string;
  type: McpServerType;
  url: string;
  bearerToken: string | null;
  headers: Record<string, string>;
}

export type McpServerInput = Omit<McpServerConfig, "id">;

export interface McpServersFile {
  servers: McpServerConfig[];
}

export type McpServerValidation =
  | { ok: true; value: McpServerInput }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface McpServerFormValues {
  name: string;
  url: string;
  bearerToken: string;
  headersText: string;
}

export type McpFormParse =
  | { ok: true; value: McpServerInput }
  | { ok: false; error: string };

export function mcpInputFromForm(values: McpServerFormValues): McpFormParse {
  const name = values.name.trim();
  if (name === "") return { ok: false, error: "name is required" };
  const url = values.url.trim();
  if (!/^https?:\/\//.test(url)) {
    return { ok: false, error: "url must start with http:// or https://" };
  }
  const headers: Record<string, string> = {};
  for (const line of values.headersText.split("\n")) {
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
  const bearerToken = values.bearerToken.trim();
  return {
    ok: true,
    value: { name, type: "remote", url, bearerToken: bearerToken === "" ? null : bearerToken, headers },
  };
}

export function validateMcpServerInput(input: unknown): McpServerValidation {
  if (!isRecord(input)) return { ok: false, error: "request body must be an object" };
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
