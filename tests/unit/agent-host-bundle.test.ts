import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { decodeAgentHostFrame, type AgentHostFrame } from "@/lib/shared/agent-host-protocol";
import { agentHostBundlePath } from "@/lib/server/agent-host/supervisor";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const bundlePath = agentHostBundlePath(repoRoot, (process.env.NEXT_DIST_DIR ?? "").trim() || ".next");

interface BundleRunOptions {
  keepStdinOpen?: boolean;
}

interface BundleRun {
  stdoutLines: string[];
  stderr: string;
  exitCode: number | null;
  dataDirEntries: string[];
}

function runBundle(
  input: string,
  env: Record<string, string> = {},
  options: BundleRunOptions = {},
): Promise<BundleRun> {
  const dataDir = mkdtempSync(path.join(tmpdir(), "pi-work-agent-host-bundle-"));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bundlePath], {
      cwd: repoRoot,
      env: { ...process.env, PI_WORK_DATA_DIR: dataDir, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdoutLines: string[] = [];
    let stdoutBuffer = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdoutBuffer += chunk;
      let index = stdoutBuffer.indexOf("\n");
      while (index !== -1) {
        const line = stdoutBuffer.slice(0, index);
        if (line.length > 0) stdoutLines.push(line);
        stdoutBuffer = stdoutBuffer.slice(index + 1);
        index = stdoutBuffer.indexOf("\n");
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
    if (!options.keepStdinOpen) child.stdin.end(input);
  });
}

function framesOf(run: BundleRun): AgentHostFrame[] {
  const frames: AgentHostFrame[] = [];
  for (const line of run.stdoutLines) {
    const decoded = decodeAgentHostFrame(line);
    expect(decoded.ok, `unreadable stdout line: ${line}`).toBe(true);
    if (decoded.ok) frames.push(decoded.frame);
  }
  return frames;
}

describe.skipIf(!existsSync(bundlePath))("agent host bundle", () => {
  it("exits on its own after the configured idle window, with nobody telling it to", async () => {
    const run = await runBundle("", { PI_WORK_AGENT_IDLE_EXIT_MS: "150" }, { keepStdinOpen: true });

    expect(run.exitCode).toBe(0);
    const statuses = framesOf(run)
      .filter((frame) => frame.type === "host_status")
      .map((frame) => (frame as { status: string }).status);
    expect(statuses).toEqual(["ready", "idle", "shutdown"]);
  }, 30_000);

  it("writes nothing but protocol frames to stdout and keeps logs on stderr", async () => {
    const run = await runBundle('{"type":"command","id":"ping-1","command":{"kind":"ping"}}\n', {
      PI_WORK_LOG_LEVEL: "info",
    });
    expect(run.exitCode).toBe(0);
    expect(run.stdoutLines.length).toBeGreaterThanOrEqual(2);
    const frames: AgentHostFrame[] = [];
    for (const line of run.stdoutLines) {
      const decoded = decodeAgentHostFrame(line);
      expect(decoded.ok, `unreadable stdout line: ${line}`).toBe(true);
      if (decoded.ok) frames.push(decoded.frame);
    }
    expect(frames[0]).toMatchObject({ type: "host_status", status: "ready" });
    expect(frames.some((frame) => frame.type === "response" && frame.id === "ping-1")).toBe(true);
    expect(run.stderr).toContain("agent host ready");
  }, 30_000);

  it("does not open or migrate a database on the startup path", async () => {
    const run = await runBundle('{"type":"command","id":"ping-1","command":{"kind":"ping"}}\n');
    expect(run.dataDirEntries.filter((entry) => entry.endsWith(".db"))).toEqual([]);
  }, 30_000);
});
