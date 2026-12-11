import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  startSessionRuntime: vi.fn(),
}));

vi.mock("@/lib/server/session-runtime-open", () => ({
  startSessionRuntime: mocks.startSessionRuntime,
}));

import { POST } from "@/app/api/agent/new/route";
import { createSandbox } from "./sandbox";

beforeEach(() => {
  createSandbox("pi-work-assistant-new-session-route-");
  vi.clearAllMocks();
  mocks.startSessionRuntime.mockResolvedValue({
    runtime: { send: vi.fn().mockResolvedValue({ ok: true }) },
    realSessionId: "session-1",
  });
});

function request(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/agent/new", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/agent/new assistant flag", () => {
  it("starts a new assistant session with the assistant runtime options", async () => {
    const response = await POST(
      request({
        cwd: process.cwd(),
        type: "prompt",
        message: "你好",
        assistant: true,
      }),
    );

    expect(response.status).toBe(200);
    expect(mocks.startSessionRuntime).toHaveBeenCalledTimes(1);
    expect(mocks.startSessionRuntime.mock.calls[0][0]).toEqual({
      sessionId: expect.stringMatching(/^__new__/),
      sessionFile: "",
      cwd: process.cwd(),
      source: "user",
      options: { sandboxPolicy: { mode: "workspace-write", approval: "ask" }, assistant: true },
    });
  });

  it("keeps ordinary new sessions unmarked", async () => {
    await POST(request({ cwd: process.cwd(), type: "prompt", message: "hi" }));

    expect(mocks.startSessionRuntime.mock.calls[0][0].options).toEqual({
      sandboxPolicy: { mode: "workspace-write", approval: "ask" },
    });
  });

  it("passes the tool selection through to the runtime", async () => {
    await POST(request({ cwd: process.cwd(), type: "prompt", message: "hi", toolNames: ["bash", "read"] }));

    expect(mocks.startSessionRuntime.mock.calls[0][0].toolNames).toEqual(["bash", "read"]);
  });

  it("answers with the real session id the runtime started", async () => {
    const response = await POST(request({ cwd: process.cwd(), type: "prompt", message: "hi" }));

    expect(await response.json()).toMatchObject({ success: true, sessionId: "session-1" });
  });
});
