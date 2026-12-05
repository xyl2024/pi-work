#!/usr/bin/env node
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const HOST_ARG = "agent-host/host.mjs";
const MOTHER_ARGS = ["next-server", "next start"];
const SETTLE_MS = 1500;

function readRssKb(pid) {
  try {
    const status = readFileSync(`/proc/${pid}/status`, "utf8");
    const match = status.match(/^VmRSS:\s+(\d+)\s+kB$/m);
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

function readCmdline(pid) {
  return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean).join(" ");
}

function readParentPid(pid) {
  return Number(readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ")[1]);
}

function listProcesses() {
  const processes = [];
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    const pid = Number(name);
    try {
      processes.push({ pid, ppid: readParentPid(pid), cmd: readCmdline(pid), rssKb: readRssKb(pid) });
    } catch {
      continue;
    }
  }
  return processes;
}

function mb(kb) {
  return kb === null ? "?" : (kb / 1024).toFixed(1);
}

function sample(options) {
  const processes = listProcesses();
  const mother = options.motherPid
    ? processes.find((entry) => entry.pid === options.motherPid)
    : processes.find((entry) => MOTHER_ARGS.some((arg) => entry.cmd.includes(arg)));
  const hosts = processes.filter(
    (entry) => entry.cmd.includes(HOST_ARG) && (!mother || entry.ppid === mother.pid),
  );
  return {
    motherPid: mother?.pid ?? null,
    motherRssMb: mother ? mb(mother.rssKb) : "0",
    hostPids: hosts.map((entry) => entry.pid),
    hostRssMb: hosts.length === 0 ? "0" : mb(hosts.reduce((total, entry) => total + (entry.rssKb ?? 0), 0)),
    hostRssMbPerProcess: hosts.map((entry) => mb(entry.rssKb)),
  };
}

function report(snapshot) {
  console.log(
    `mother: ${snapshot.motherPid ? `pid ${snapshot.motherPid}, VmRSS ${snapshot.motherRssMb} MB` : "not running"}`,
  );
  console.log(
    snapshot.hostPids.length === 0
      ? "agent host: VmRSS 0 MB (no agent host)"
      : `agent host: pid ${snapshot.hostPids.join(", ")}, VmRSS ${snapshot.hostRssMb} MB (${snapshot.hostRssMbPerProcess.join(" + ")})`,
  );
  console.log(`total: ${(Number(snapshot.motherRssMb) + Number(snapshot.hostRssMb)).toFixed(1)} MB`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function hostBundleFrames(child, onFrame) {
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let index = buffer.indexOf("\n");
    while (index !== -1) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (line.length > 0) {
        try {
          onFrame(JSON.parse(line));
        } catch {
        }
      }
      index = buffer.indexOf("\n");
    }
  });
}

async function probeHost(bundlePath) {
  const dataDir = mkdtempSync(path.join(tmpdir(), "pi-work-rss-data-"));
  const workDir = mkdtempSync(path.join(tmpdir(), "pi-work-rss-cwd-"));
  const child = spawn(
    process.execPath,
    ["--max-semi-space-size=2", "--max-old-space-size=384", bundlePath],
    {
      env: {
        ...process.env,
        PI_WORK_DATA_DIR: dataDir,
        PI_CODING_AGENT_DIR: path.join(dataDir, "agent"),
        PI_WORK_LOG_FILE: "off",
        PI_WORK_LOG_LEVEL: process.env.PI_WORK_LOG_LEVEL ?? "warn",
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const waiters = new Map();
  let sequence = 0;
  hostBundleFrames(child, (frame) => {
    if (frame.type === "response" && waiters.has(frame.id)) {
      waiters.get(frame.id)(frame);
      waiters.delete(frame.id);
    }
  });
  const request = (command) =>
    new Promise((resolve) => {
      const id = `probe-${++sequence}`;
      waiters.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ type: "command", id, command })}\n`);
    });

  try {
    await sleep(SETTLE_MS);
    console.log(`agent host (ready, no session): VmRSS ${mb(readRssKb(child.pid))} MB`);
    const opened = await request({
      kind: "open_session",
      request: { sessionId: "rss-probe", sessionFile: null, cwd: workDir, source: "user" },
    });
    if (!opened.ok) console.log(`open_session failed: ${opened.error.code} ${opened.error.message}`);
    await sleep(SETTLE_MS);
    console.log(`agent host (one live session): VmRSS ${mb(readRssKb(child.pid))} MB`);
    child.stdin.end();
    await new Promise((resolve) => child.on("exit", resolve));
    console.log("agent host (after shutdown): VmRSS 0 MB (process gone)");
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  const options = { motherPid: null, intervalMs: 0, json: false, probeBundle: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--mother") options.motherPid = Number(argv[++index]);
    else if (arg === "--watch") options.intervalMs = Number(argv[++index] ?? 2000) || 2000;
    else if (arg === "--json") options.json = true;
    else if (arg === "--probe-host") options.probeBundle = argv[++index];
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
if (process.platform !== "linux") {
  console.error("this script reads /proc and only runs on linux");
  process.exit(1);
}

if (options.probeBundle) {
  await probeHost(path.resolve(options.probeBundle));
} else if (options.intervalMs > 0) {
  console.log(`sampling every ${options.intervalMs} ms; ctrl-c to stop`);
  setInterval(() => {
    const snapshot = sample(options);
    if (options.json) console.log(JSON.stringify(snapshot));
    else report(snapshot);
  }, options.intervalMs);
} else {
  const snapshot = sample(options);
  if (options.json) console.log(JSON.stringify(snapshot));
  else report(snapshot);
}
