#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const vitestBin = path.join(repoRoot, "node_modules/.bin/vitest");

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const value = (name, fallback) => {
  const hit = argv.find((arg) => arg.startsWith(`--${name}=`));
  return hit === undefined ? fallback : hit.slice(name.length + 3);
};

const timeoutMs = Number(value("timeout", "90000"));
const shard = value("shard", null);
const withInstance = flag("with-instance");
const listOnly = flag("list");

const TEST_FILE = /^tests\/.*\.(test|spec)\.ts$/;
const hermeticScript = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")).scripts["test:hermetic"];
const excludes = [...hermeticScript.matchAll(/--exclude\s+"([^"]+)"/g)].map((hit) => hit[1]);

const env = { ...process.env };
env.PI_WORK_TEST_SKIP_INSTANCE = withInstance ? undefined : "1";
if (env.PI_WORK_TEST_SKIP_INSTANCE === undefined) delete env.PI_WORK_TEST_SKIP_INSTANCE;

function collectFiles() {
  const result = spawnSync(vitestBin, ["list", "--filesOnly", ...excludes.flatMap((pattern) => ["--exclude", pattern])], {
    cwd: repoRoot,
    env,
    encoding: "utf8",
    timeout: 300_000,
  });
  const files = (result.stdout ?? "").split("\n").map((line) => line.trim()).filter((line) => TEST_FILE.test(line));
  if (files.length === 0) {
    console.error((result.stderr ?? "").trim());
    process.exit(1);
  }
  return files;
}

function runSubset(files) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(vitestBin, ["run", "--reporter=dot", ...files], {
      cwd: repoRoot,
      env,
      stdio: "ignore",
      detached: true,
    });
    let settled = false;
    const finish = (outcome, code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ outcome, code, elapsedMs: Date.now() - started });
    };
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
      }
      finish("hang", null);
    }, timeoutMs);
    child.on("exit", (code, signal) => finish(signal === "SIGKILL" ? "hang" : code === 0 ? "ok" : "fail", code));
  });
}

function shardRange(count, index, shards) {
  const base = Math.floor(count / shards);
  const remainder = count % shards;
  if (remainder >= index) {
    const size = base + 1;
    return [size * (index - 1), size * index];
  }
  const start = remainder * (base + 1) + (index - remainder - 1) * base;
  return [start, start + base];
}

function applyShard(files) {
  if (shard === null) return files;
  const [indexText, countText] = shard.split("/");
  const index = Number(indexText);
  const count = Number(countText);
  if (!Number.isInteger(index) || !Number.isInteger(count) || index < 1 || index > count) {
    throw new Error(`--shard 要写成 <序号>/<片数>，收到 ${shard}`);
  }
  const [start, end] = shardRange(files.length, index, count);
  return [...files]
    .map((file) => ({ file, hash: createHash("sha1").update(`/${file}`).digest("hex") }))
    .sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0))
    .slice(start, end)
    .map(({ file }) => file);
}

async function bisect(files) {
  const label = files.length === 1 ? files[0] : `${files.length} 个文件`;
  const result = await runSubset(files);
  console.log(`${label}: ${result.outcome} (${Math.round(result.elapsedMs / 1000)}s)`);
  if (result.outcome === "ok") return null;
  if (result.outcome === "fail") return { kind: "failure", files };
  if (files.length === 1) return { kind: "hang", files };
  const middle = Math.ceil(files.length / 2);
  const found = await bisect(files.slice(0, middle));
  if (found !== null) return found;
  return bisect(files.slice(middle));
}

const files = applyShard(collectFiles()).sort();
if (files.length === 0) {
  console.log("[locate-hang] 范围内没有测试文件");
  process.exit(0);
}
if (listOnly) {
  console.log(files.join("\n"));
  process.exit(0);
}

console.log(`[locate-hang] ${files.length} 个文件，单次上限 ${Math.round(timeoutMs / 1000)}s`);
const result = await bisect(files);
if (result === null) {
  console.log("[locate-hang] 没复现：范围整体通过");
  process.exit(0);
}
if (result.kind === "failure") {
  console.log("[locate-hang] 范围里有普通失败但没挂起，直接跑一次拿失败用例：");
  console.log(`  ${vitestBin} run ${files.join(" ")}`);
  process.exit(1);
}
if (result.files.length === 1) {
  console.log(`[locate-hang] 挂起的文件：${result.files[0]}`);
} else {
  console.log(`[locate-hang] 单独每一半都正常，只有一起跑才挂：${result.files.join(" ")}`);
}
process.exit(1);
