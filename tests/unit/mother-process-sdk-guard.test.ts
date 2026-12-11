import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const PI_SDK_MODULES = ["@earendil-works/pi-coding-agent", "@earendil-works/pi-ai", "@earendil-works/pi-agent-core"];
const RESOLVE_EXTENSIONS = [".ts", ".tsx", ".js", ".mjs"];

const BOOTSTRAP_MODULES = [
  "instrumentation.ts",
  "lib/server/wechat/startup.ts",
  "lib/server/network-proxy.ts",
  "lib/server/file-access-prewarm.ts",
  "lib/server/audit-databases.ts",
  "lib/server/scheduler/startup.ts",
  "lib/server/memory-migration.ts",
  "lib/server/subagent-startup.ts",
  "lib/server/terminal/startup.ts",
  "lib/server/open-management/startup.ts",
  "lib/server/sessions/index-store.ts",
];

const HOST_SIDE_MODULES = ["lib/server/agent-host/main.ts"];

const STATIC_IMPORT_SPECIFIER = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^"'();]*?\s+from\s+)?["']([^"']+)["']/g;

function resolveSpecifier(root: string, fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = path.join(root, specifier.slice(2));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(fromFile), specifier);
  else return null;
  const candidates = [
    base,
    ...RESOLVE_EXTENSIONS.map((extension) => base + extension),
    ...RESOLVE_EXTENSIONS.map((extension) => path.join(base, `index${extension}`)),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function staticImportsOf(file: string): string[] {
  const source = readFileSync(file, "utf8");
  return [...source.matchAll(STATIC_IMPORT_SPECIFIER)].map((match) => match[1] as string);
}

function sourceFilesUnder(root: string, dir: string): string[] {
  const absolute = path.join(root, dir);
  if (!existsSync(absolute)) return [];
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current)) {
      const full = path.join(current, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (/\.(ts|tsx|mjs|js)$/.test(entry) && !entry.endsWith(".d.ts")) found.push(full);
    }
  };
  walk(absolute);
  return found;
}

function chainTo(root: string, file: string, parents: Map<string, string | null>): string[] {
  const chain = [path.relative(root, file)];
  let current = parents.get(file) ?? null;
  while (current) {
    chain.unshift(path.relative(root, current));
    current = parents.get(current) ?? null;
  }
  return chain;
}

interface SdkReach {
  importer: string;
  chain: string[];
}

function sdkReachesInClosure(input: { root: string; entries: string[] }): SdkReach[] {
  const parents = new Map<string, string | null>();
  const visited = new Set<string>();
  const queue: string[] = [];
  for (const entry of input.entries) {
    const absolute = path.join(input.root, entry);
    if (existsSync(absolute)) queue.push(absolute);
  }
  const reaches: SdkReach[] = [];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (visited.has(file)) continue;
    visited.add(file);
    const chain = chainTo(input.root, file, parents);
    for (const specifier of staticImportsOf(file)) {
      if (PI_SDK_MODULES.some((module) => specifier === module || specifier.startsWith(`${module}/`))) {
        reaches.push({ importer: path.relative(input.root, file), chain });
        continue;
      }
      const resolved = resolveSpecifier(input.root, file, specifier);
      if (!resolved || visited.has(resolved)) continue;
      if (!parents.has(resolved)) parents.set(resolved, file);
      queue.push(resolved);
    }
  }
  return reaches;
}

function rpcManagerStaticImporters(input: { root: string; files: string[]; allowed: string[] }): string[] {
  const rpcManager = path.join(input.root, "lib/server/rpc-manager.ts");
  const allowed = new Set(input.allowed.map((file) => path.join(input.root, file)));
  return input.files
    .filter((file) => !allowed.has(file))
    .filter((file) =>
      staticImportsOf(file).some((specifier) => resolveSpecifier(input.root, file, specifier) === rpcManager),
    )
    .map((file) => path.relative(input.root, file));
}

describe("mother process does not load the pi SDK", () => {
  it("keeps the bootstrap closure free of the pi SDK", () => {
    const reaches = sdkReachesInClosure({ root: ROOT, entries: BOOTSTRAP_MODULES });
    const report = reaches.map((reach) => reach.chain.join(" -> ")).join("\n");
    expect(reaches, `these startup modules pull the pi SDK into the mother process:\n${report}`).toEqual([]);
  });

  it("imports rpc-manager statically only from the agent host entry", () => {
    const files = [
      ...sourceFilesUnder(ROOT, "app"),
      ...sourceFilesUnder(ROOT, "lib"),
      path.join(ROOT, "instrumentation.ts"),
    ];
    const offenders = rpcManagerStaticImporters({ root: ROOT, files, allowed: HOST_SIDE_MODULES });
    expect(
      offenders,
      `static import of lib/server/rpc-manager drags the pi SDK into the mother process: ${offenders.join(", ")}`,
    ).toEqual([]);
  });

  it("reports a module that reaches the pi SDK through a static import", () => {
    const root = mkdtempSync(path.join(tmpdir(), "sdk-guard-"));
    try {
      writeFileSync(path.join(root, "entry.ts"), 'import { boot } from "./bootstrap";\nvoid boot;\n');
      writeFileSync(
        path.join(root, "bootstrap.ts"),
        'import type { Shape } from "@earendil-works/pi-coding-agent";\nexport const boot: Shape | null = null;\n',
      );
      expect(sdkReachesInClosure({ root, entries: ["entry.ts"] })).toEqual([]);

      writeFileSync(
        path.join(root, "bootstrap.ts"),
        'import { createAgentSession } from "@earendil-works/pi-coding-agent";\nexport const boot = createAgentSession;\n',
      );
      const reaches = sdkReachesInClosure({ root, entries: ["entry.ts"] });
      expect(reaches).toHaveLength(1);
      expect(reaches[0]?.importer).toBe("bootstrap.ts");
      expect(reaches[0]?.chain).toEqual(["entry.ts", "bootstrap.ts"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("passes a dynamic import and names a static import of rpc-manager", () => {
    const root = mkdtempSync(path.join(tmpdir(), "sdk-guard-rpc-"));
    try {
      const moduleDir = path.join(root, "lib/server");
      mkdirSync(moduleDir, { recursive: true });
      writeFileSync(path.join(moduleDir, "rpc-manager.ts"), "export const startRpcSession = 1;\n");
      writeFileSync(
        path.join(moduleDir, "mother.ts"),
        'export async function run() {\n  const { startRpcSession } = await import("./rpc-manager");\n  return startRpcSession;\n}\n',
      );
      const dynamicFiles = [path.join(moduleDir, "mother.ts")];
      expect(rpcManagerStaticImporters({ root, files: dynamicFiles, allowed: [] })).toEqual([]);

      writeFileSync(
        path.join(moduleDir, "mother.ts"),
        'import { startRpcSession } from "./rpc-manager";\nexport const run = startRpcSession;\n',
      );
      expect(rpcManagerStaticImporters({ root, files: dynamicFiles, allowed: [] })).toEqual(["lib/server/mother.ts"]);
      expect(rpcManagerStaticImporters({ root, files: dynamicFiles, allowed: ["lib/server/mother.ts"] })).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
