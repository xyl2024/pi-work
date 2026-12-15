import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveConfigValue } from "@/lib/server/config-value";
import { POST } from "@/app/api/models-config/discover/route";

describe("config value resolution", () => {
  it("treats a plain string as a literal", () => {
    expect(resolveConfigValue("sk-literal", {})).toEqual({ ok: true, value: "sk-literal" });
  });

  it("expands $VAR and ${VAR} references", () => {
    expect(resolveConfigValue("$MY_KEY", { MY_KEY: "from-env" })).toEqual({ ok: true, value: "from-env" });
    expect(resolveConfigValue("${MY_KEY}-suffix", { MY_KEY: "from-env" })).toEqual({
      ok: true,
      value: "from-env-suffix",
    });
  });

  it("names the missing environment variable", () => {
    const result = resolveConfigValue("$MISSING_KEY", {});
    expect(result.ok).toBe(false);
    expect(result.ok ? null : result.problem).toEqual({ code: "missingEnvVar", params: { name: "MISSING_KEY" } });
  });

  it("reads the key from a shell command", () => {
    expect(resolveConfigValue("!echo shell-secret")).toEqual({ ok: true, value: "shell-secret" });
  });

  it("reports a failing shell command instead of returning a value", () => {
    const result = resolveConfigValue("!exit 3");
    expect(result.ok).toBe(false);
    expect(result.ok ? null : result.problem.code).toBe("commandFailed");
  });
});

const SECRET = "sk-live-secret-123";

function postDiscover(body: unknown): Promise<Response> {
  return POST(
    new Request("http://localhost/api/models-config/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function stubFetch(respond: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const stub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return respond();
  });
  vi.stubGlobal("fetch", stub);
  return calls;
}

const validBody = { api: "openai-completions", baseUrl: "https://gw.example.com/v1", apiKey: SECRET };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/models-config/discover", () => {
  it("returns the discovered models and sends the mapped request", async () => {
    const calls = stubFetch(
      () =>
        new Response(JSON.stringify({ data: [{ id: "gpt-a", name: "GPT A", contextWindow: 128000 }] }), {
          status: 200,
        }),
    );
    const response = await postDiscover(validBody);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      models: [{ id: "gpt-a", name: "GPT A", contextWindow: 128000 }],
    });
    expect(calls[0].url).toBe("https://gw.example.com/v1/models");
    expect(calls[0].init?.headers).toEqual({ accept: "application/json", authorization: `Bearer ${SECRET}` });
    expect(calls[0].init?.redirect).toBe("error");
  });

  it("resolves env var and shell command keys on the server", async () => {
    process.env.PI_WORK_DISCOVER_TEST_KEY = "env-secret";
    const calls = stubFetch(() => new Response(JSON.stringify({ data: [] }), { status: 200 }));
    const fromEnv = await postDiscover({ ...validBody, apiKey: "$PI_WORK_DISCOVER_TEST_KEY" });
    const fromShell = await postDiscover({ ...validBody, apiKey: "!echo shell-secret" });
    delete process.env.PI_WORK_DISCOVER_TEST_KEY;
    expect(fromEnv.status).toBe(200);
    expect(fromShell.status).toBe(200);
    expect(calls[0].init?.headers).toMatchObject({ authorization: "Bearer env-secret" });
    expect(calls[1].init?.headers).toMatchObject({ authorization: "Bearer shell-secret" });
  });

  it("rejects malformed bodies before calling upstream", async () => {
    const calls = stubFetch(() => new Response("{}", { status: 200 }));
    for (const [body, code] of [
      [{}, "missingEndpoint"],
      [{ api: "openai-completions" }, "missingEndpoint"],
      [{ baseUrl: "https://x" }, "missingEndpoint"],
      [{ ...validBody, api: "azure" }, "unsupportedApi"],
    ] as const) {
      const response = await postDiscover(body);
      expect(response.status).toBe(400);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(((await response.json()) as { code: string }).code).toBe(code);
    }
    const invalid = await POST(
      new Request("http://localhost/api/models-config/discover", { method: "POST", body: "not json" }),
    );
    expect(invalid.status).toBe(400);
    expect(invalid.headers.get("Cache-Control")).toBe("no-store");
    expect(((await invalid.json()) as { code: string }).code).toBe("invalidJson");
    expect(calls).toHaveLength(0);
  });

  it("rejects an empty or unresolvable key with the reason", async () => {
    const calls = stubFetch(() => new Response("{}", { status: 200 }));
    const empty = await postDiscover({ ...validBody, apiKey: "  " });
    expect(empty.status).toBe(400);
    expect(empty.headers.get("Cache-Control")).toBe("no-store");
    expect(((await empty.json()) as { code: string }).code).toBe("emptyApiKey");
    const unresolved = await postDiscover({ ...validBody, apiKey: "$PI_WORK_DISCOVER_MISSING_KEY" });
    expect(unresolved.status).toBe(400);
    expect(unresolved.headers.get("Cache-Control")).toBe("no-store");
    const unresolvedBody = (await unresolved.json()) as { error: string; code: string; params: { name: string } };
    expect(unresolvedBody.code).toBe("missingEnvVar");
    expect(unresolvedBody.params).toEqual({ name: "PI_WORK_DISCOVER_MISSING_KEY" });
    expect(JSON.stringify(unresolvedBody)).toContain("PI_WORK_DISCOVER_MISSING_KEY");
    expect(calls).toHaveLength(0);
  });

  it("rejects a failing shell command key before calling upstream", async () => {
    const calls = stubFetch(() => new Response("{}", { status: 200 }));
    const response = await postDiscover({ ...validBody, apiKey: "!exit 3" });
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as { error: string; code: string };
    expect(body.code).toBe("commandFailed");
    expect(body.error).toMatch(/command/i);
    expect(calls).toHaveLength(0);
  });

  it("asks the user to check the API key on 401 and 403", async () => {
    for (const status of [401, 403]) {
      stubFetch(() => new Response(`invalid key ${SECRET}`, { status }));
      const response = await postDiscover(validBody);
      expect(response.status).toBe(502);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      const body = (await response.json()) as { error: string; code: string; params: { status: string } };
      expect(body.code).toBe("keyRejected");
      expect(body.params).toEqual({ status: String(status) });
      expect(body.error).toMatch(/API Key/i);
      expect(body.error).not.toContain(SECRET);
      vi.unstubAllGlobals();
    }
  });

  it("keeps the key out of upstream error messages", async () => {
    stubFetch(() => new Response(`boom ${SECRET} denied`, { status: 500 }));
    const response = await postDiscover(validBody);
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(text).not.toContain(SECRET);
    expect(text).toContain("500");
  });

  it("points at manual entry when the payload is not a model list", async () => {
    stubFetch(() => new Response("<html>nope</html>", { status: 200 }));
    const notJson = await postDiscover(validBody);
    expect(notJson.status).toBe(502);
    expect(notJson.headers.get("Cache-Control")).toBe("no-store");
    expect(JSON.stringify(await notJson.json())).toMatch(/manually/i);
    vi.unstubAllGlobals();

    stubFetch(() => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const unknownShape = await postDiscover(validBody);
    expect(unknownShape.status).toBe(502);
    expect(((await unknownShape.json()) as { code: string }).code).toBe("noModels");
  });

  it("fails when the response body exceeds 4 MiB", async () => {
    stubFetch(() => new Response(`{"data":[${" ".repeat(4 * 1024 * 1024)}]}`, { status: 200 }));
    const response = await postDiscover(validBody);
    expect(response.status).toBe(502);
  });

  it("reports an unreachable endpoint as a failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("redirect mode is set to error");
      }),
    );
    const response = await postDiscover(validBody);
    expect(response.status).toBe(502);
  });
});
