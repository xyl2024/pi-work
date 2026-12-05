import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMocks = vi.hoisted(() => ({
  getRpcSession: vi.fn(),
  startSessionRuntime: vi.fn(),
}));

vi.mock("@/lib/server/session-runtime-open", () => ({
  startSessionRuntime: rpcMocks.startSessionRuntime,
}));

vi.mock("@/lib/server/rpc-manager", () => ({
  getRpcSession: rpcMocks.getRpcSession,
}));

import {
  rejectPendingH5Permissions,
  rpcH5SessionPort,
} from "@/lib/server/open-management/h5-service";
import { H5_PERMISSION_GATE_TIMEOUT_MS } from "@/lib/shared/h5-limits";
import { enableH5Entry, readH5Config, saveH5Config } from "@/lib/server/open-api/credentials";
import { InteractionGates } from "@/lib/server/interaction-gates";
import type { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import type { SessionEvent } from "@/lib/shared/session-events";
import type { AskUserQuestion } from "@/lib/shared/ask-user-questions-tool-types";

let dataDir: string;
let savedDataDir: string | undefined;

beforeEach(() => {
  savedDataDir = process.env.PI_WORK_DATA_DIR;
  dataDir = mkdtempSync(join(tmpdir(), "h5-permission-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
  rpcMocks.getRpcSession.mockReset();
  rpcMocks.startSessionRuntime.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  if (savedDataDir === undefined) delete process.env.PI_WORK_DATA_DIR;
  else process.env.PI_WORK_DATA_DIR = savedDataDir;
  rmSync(dataDir, { recursive: true, force: true });
});

function channelFor(cwd: string): string {
  const slug = enableH5Entry(cwd).h5.slug;
  if (!slug) throw new Error("h5 entry without slug");
  return slug;
}

function stubStart() {
  const send = vi.fn(async () => ({}));
  const wrapper = {
    sessionFile: "/tmp/h5.jsonl",
    isAlive: () => true,
    isRunning: () => false,
    snapshotPendingGates: () => [],
    send,
  };
  rpcMocks.getRpcSession.mockReturnValue(undefined);
  rpcMocks.startSessionRuntime.mockResolvedValue({ runtime: wrapper, realSessionId: "s1" });
  return send;
}

async function startConfigured(cwd: string, permissionMode: "confirm" | "full_access") {
  const slug = channelFor(cwd);
  saveH5Config(cwd, { permissionMode, toolNames: ["read"] });
  await rpcH5SessionPort.ensureSession({
    key: { slug, instanceId: "i1" },
    cwd,
    config: readH5Config(cwd),
  });
  return { slug, args: rpcMocks.startSessionRuntime.mock.calls[0][0] };
}

describe("h5 permission mode launch options", () => {
  it("starts a confirm channel with the confirm mode and a 60 second gate", async () => {
    stubStart();
    const { args } = await startConfigured("/work/confirm", "confirm");

    expect(args.source).toBe("h5");
    expect(args.options).toMatchObject({
      permissionMode: "confirm",
      permissionGateTimeoutMs: H5_PERMISSION_GATE_TIMEOUT_MS,
    });
    expect(H5_PERMISSION_GATE_TIMEOUT_MS).toBe(60_000);
  });

  it("starts a full-access channel with full access and no extra mode switch", async () => {
    const send = stubStart();
    const { args } = await startConfigured("/work/full", "full_access");

    expect(args.options).toMatchObject({ permissionMode: "full_access" });
    expect(send).not.toHaveBeenCalledWith({ type: "set_permission_mode", mode: "full_access" });
  });
});

function makeGates() {
  const emitted: SessionEvent[] = [];
  const gates = new InteractionGates({ emit: (event) => emitted.push(event) });
  return { gates, emitted };
}

const gate = (toolCallId: string) => ({
  toolCallId,
  rule: "rm -rf",
  command: "rm -rf build",
  what: 'the dangerous-command rule "rm -rf"',
  timeoutMs: H5_PERMISSION_GATE_TIMEOUT_MS,
});

const questions: AskUserQuestion[] = [
  {
    question: "Where?",
    header: "Location",
    multiSelect: false,
    required: true,
    options: [
      { label: "src", description: "Source tree." },
      { label: "tests", description: "Test tree." },
    ],
  },
];

describe("h5 gate timeout and disconnect", () => {
  it("denies a gate nobody answers within 60 seconds", async () => {
    vi.useFakeTimers();
    const { gates } = makeGates();
    const pending = gates.runPermissionGate(gate("call-1"));

    await vi.advanceTimersByTimeAsync(H5_PERMISSION_GATE_TIMEOUT_MS);
    const outcome = await pending;

    expect(outcome.decision).toBe("deny");
    expect(gates.snapshot()).toEqual([]);
  });

  it("denies every pending permission gate on disconnect but leaves user input alone", async () => {
    const { gates } = makeGates();
    const first = gates.runPermissionGate(gate("call-1"));
    const second = gates.runPermissionGate(gate("call-2"));
    const question = gates.requestUserInput({ toolCallId: "q1", questions, timeoutMs: null });

    rejectPendingH5Permissions({ gates } as unknown as AgentSessionWrapper);

    await expect(first).resolves.toMatchObject({ decision: "deny" });
    await expect(second).resolves.toMatchObject({ decision: "deny" });
    expect(gates.snapshot()).toEqual([
      expect.objectContaining({ type: "ask_user_questions_request", toolCallId: "q1" }),
    ]);
    gates.resolveUserInput("q1", { cancelled: true });
    await expect(question).resolves.toEqual({ kind: "cancelled" });
  });

  it("opens a fresh gate after a denial so the command can be retried", async () => {
    const { gates, emitted } = makeGates();
    const first = gates.runPermissionGate(gate("call-1"));
    expect(gates.resolvePermission("call-1", "deny")).toBe(true);
    await expect(first).resolves.toMatchObject({ decision: "deny" });

    const retry = gates.runPermissionGate(gate("call-2"));
    expect(emitted.filter((event) => event.type === "permission_request")).toHaveLength(2);
    expect(gates.resolvePermission("call-2", "allow_once")).toBe(true);
    await expect(retry).resolves.toEqual({ decision: "allow" });
  });
});
