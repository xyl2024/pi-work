import { describe, expect, it } from "vitest";
import { readConfig } from "@/lib/server/config";
import { GET as getSettings, PUT as putSettings } from "@/app/api/settings/route";
import { DEFAULT_SANDBOX_POLICY } from "@/lib/shared/sandbox-policy";
import { createSandbox } from "./sandbox";

function sandbox(): void {
  createSandbox("pi-work-new-session-sandbox-settings-");
}

function put(body: unknown): Promise<Response> {
  return putSettings(
    new Request("http://localhost:30143/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("new session sandbox settings", () => {
  it("starts from the shipped default policy", async () => {
    sandbox();

    const body = await (await getSettings()).json();

    expect(body.new_session_sandbox).toEqual(DEFAULT_SANDBOX_POLICY);
  });

  it("writes a mode and an approval policy through the settings route", async () => {
    sandbox();

    const response = await put({ new_session_sandbox: { mode: "full-access", approval: "never" } });
    expect(response.status).toBe(200);

    expect(readConfig().new_session_sandbox).toEqual({ mode: "full-access", approval: "never" });
    expect((await (await getSettings()).json()).new_session_sandbox).toEqual({
      mode: "full-access",
      approval: "never",
    });
  });

  it("rejects a policy with an unknown mode without writing", async () => {
    sandbox();

    const response = await put({ new_session_sandbox: { mode: "yolo", approval: "ask" } });

    expect(response.status).toBe(400);
    expect(readConfig().new_session_sandbox).toEqual(DEFAULT_SANDBOX_POLICY);
  });

  it("rejects a bare mode string", async () => {
    sandbox();

    const response = await put({ new_session_sandbox: "read-only" });

    expect(response.status).toBe(400);
    expect(readConfig().new_session_sandbox).toEqual(DEFAULT_SANDBOX_POLICY);
  });

  it("keeps other config keys when the policy changes", async () => {
    sandbox();
    await put({ load_pi_docs: false });

    await put({ new_session_sandbox: { mode: "read-only", approval: "ask" } });

    expect(readConfig().load_pi_docs).toBe(false);
    expect(readConfig().new_session_sandbox).toEqual({ mode: "read-only", approval: "ask" });
  });
});
