import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { decodeAgentHostFrame, type AgentHostFrame } from "@/lib/shared/agent-host-protocol";
import { resolveAgentHostLaunch } from "@/lib/server/agent-host/supervisor";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

interface SourceRun {
  stdoutLines: string[];
  stderr: string;
  exitCode: number | null;
  dataDirEntries: string[];
}

function runSourceHost(input: string): Promise<SourceRun> {
  const dataDir = mkdtempSync(path.join(tmpdir(), "pi-work-agent-host-source-"));
  const launch = resolveAgentHostLaunch({
    root: repoRoot,
    distDir: "no-such-dist",
    env: { ...process.env, PI_WORK_DATA_DIR: dataDir, PI_WORK_LOG_LEVEL: "info" },
  });
  if (!launch.ok) throw new Error(launch.reason);
  expect(launch.launch.fromSource).toBe(true);

  return new Promise((resolve, reject) => {
    const child = spawn(launch.launch.file, launch.launch.args, {
      cwd: launch.launch.cwd,
      env: launch.launch.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdoutLines: string[] = [];
    let pending = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      pending += chunk;
      let index = pending.indexOf("\n");
      while (index !== -1) {
        const line = pending.slice(0, index);
        if (line.length > 0) stdoutLines.push(line);
        pending = pending.slice(index + 1);
        index = pending.indexOf("\n");
      }
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      const entries = existsSync(dataDir) ? readdirSync(dataDir) : [];
      rmSync(dataDir, { recursive: true, force: true });
      resolve({ stdoutLines, stderr, exitCode: code, dataDirEntries: entries });
    });
    child.stdin.end(input);
  });
}

function framesOf(run: SourceRun): AgentHostFrame[] {
  const frames: AgentHostFrame[] = [];
  for (const line of run.stdoutLines) {
    const decoded = decodeAgentHostFrame(line);
    expect(decoded.ok, `unreadable stdout line: ${line}`).toBe(true);
    if (decoded.ok) frames.push(decoded.frame);
  }
  return frames;
}

describe("the agent host run straight from its source entry", () => {
  it("comes up, answers a ping and keeps stdout to protocol frames only", async () => {
    const run = await runSourceHost('{"type":"command","id":"ping-1","command":{"kind":"ping"}}\n');

    expect(run.exitCode).toBe(0);
    const frames = framesOf(run);
    expect(frames[0]).toMatchObject({ type: "host_status", status: "ready" });
    expect(frames.some((frame) => frame.type === "response" && frame.id === "ping-1")).toBe(true);
    expect(run.stderr).toContain("agent host ready");
  }, 120_000);

  it("does not open or migrate a database on the startup path", async () => {
    const run = await runSourceHost('{"type":"command","id":"ping-1","command":{"kind":"ping"}}\n');

    expect(run.dataDirEntries.filter((entry) => entry.endsWith(".db"))).toEqual([]);
  }, 120_000);
});
