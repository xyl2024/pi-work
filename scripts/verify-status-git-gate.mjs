import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FALLBACK_POLL_MS = 300;
const GIT_CACHE_GRACE_MS = 3_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await import(join(ROOT, "scripts/ts-source-hooks.mjs"));
const { createStatusBroadcaster } = await import(join(ROOT, "lib/server/status-stream/broadcaster.ts"));
const { createCwdSource } = await import(join(ROOT, "lib/server/status-stream/sources.ts"));

const workdir = mkdtempSync(join(tmpdir(), "pi-work-git-gate-"));
const repo = join(workdir, "repo");
const binDir = join(workdir, "bin");
const logPath = join(workdir, "git-calls.log");
const results = [];

function check(label, ok, detail) {
  results.push({ label, ok, detail });
  console.log(`${ok ? "通过" : "失败"}  ${label}  ${detail}`);
}

function gitCalls() {
  if (!existsSync(logPath)) return 0;
  return readFileSync(logPath, "utf8").split("\n").filter(Boolean).length;
}

async function waitFor(predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(25);
  }
  return predicate();
}

function installGitShim(realGit) {
  mkdirSync(binDir);
  const shim = join(binDir, "git");
  writeFileSync(shim, `#!/bin/sh\nprintf '%s\\n' "$1" >> "$PI_WORK_GIT_CALL_LOG"\nexec "$PI_WORK_REAL_GIT" "$@"\n`, { mode: 0o755 });
  process.env.PI_WORK_GIT_CALL_LOG = logPath;
  process.env.PI_WORK_REAL_GIT = realGit;
  process.env.PATH = `${binDir}:${process.env.PATH}`;
}

let unsubscribe = () => {};

try {
  const realGit = execFileSync("sh", ["-c", "command -v git"]).toString().trim();
  mkdirSync(repo);
  execFileSync(realGit, ["init"], { cwd: repo, stdio: "ignore" });
  installGitShim(realGit);
  writeFileSync(logPath, "");

  const topic = `cwd:${repo}`;
  const broadcaster = createStatusBroadcaster(() =>
    createCwdSource(topic, { fallbackPollMs: FALLBACK_POLL_MS, fallbackMinGapMs: 0 }),
  );

  let frames = 0;
  unsubscribe = broadcaster.subscribe([topic], () => {
    frames += 1;
  });

  const gotFirstFrame = await waitFor(() => frames >= 1, 5_000);
  const afterFirstFrame = gitCalls();
  check("有订阅者时为首帧快照执行 git 子进程", gotFirstFrame && afterFirstFrame > 0, `帧 ${frames}，git 调用 ${afterFirstFrame}`);

  await sleep(GIT_CACHE_GRACE_MS);
  const duringSubscription = gitCalls();
  check("订阅期间兜底轮询继续取数", duringSubscription > afterFirstFrame, `git 调用 ${afterFirstFrame} → ${duringSubscription}`);

  unsubscribe();
  unsubscribe = () => {};
  const afterUnsubscribe = gitCalls();
  await sleep(FALLBACK_POLL_MS * 12);
  const afterSilence = gitCalls();
  check("没有订阅者后不再为该目录执行 git 子进程", afterSilence === afterUnsubscribe, `静默 ${FALLBACK_POLL_MS * 12}ms，git 调用 ${afterUnsubscribe} → ${afterSilence}`);

  const resubscribe = broadcaster.subscribe([topic], () => {});
  const resumed = await waitFor(() => gitCalls() > afterSilence, 5_000);
  resubscribe();
  check("再次订阅后取数恢复（计数仍然有效）", resumed, `git 调用 ${afterSilence} → ${gitCalls()}`);
} catch (error) {
  check("脚本执行", false, String(error));
} finally {
  unsubscribe();
  rmSync(workdir, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.ok);
console.log(failed.length === 0 ? "结论：全部通过。" : `结论：${failed.length} 项失败。`);
process.exit(failed.length === 0 ? 0 : 1);
