import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const distDir = (process.env.NEXT_DIST_DIR ?? "").trim() || ".next";
const outDir = path.join(root, distDir, "agent-host");
const entry = path.join(root, "lib", "server", "agent-host", "main.ts");
const loaderPath = path.join(root, "scripts", "ts-transpile-loader.cjs");

const { SERVER_EXTERNAL_PACKAGES } = require(path.join(root, "external-packages.js"));
const webpackModule = require("next/dist/compiled/webpack/webpack");
const webpack = webpackModule.webpack ?? webpackModule;

function readPackageManifest(name) {
  try {
    return JSON.parse(readFileSync(path.join(root, "node_modules", name, "package.json"), "utf8"));
  } catch {
    return null;
  }
}

function externalTypeFor(name) {
  const manifest = readPackageManifest(name);
  const entry = manifest?.exports?.["."];
  const requireEntry = entry && typeof entry === "object" ? entry.require : undefined;
  if (requireEntry) return "node-commonjs";
  return manifest?.type === "module" ? "module" : "node-commonjs";
}

function externalsFor(packages) {
  return [
    (ctx, callback) => {
      const request = ctx.request;
      const match = packages.find((name) => request === name || request.startsWith(`${name}/`));
      if (!match) {
        callback();
        return;
      }
      callback(null, `${externalTypeFor(match)} ${request}`);
    },
  ];
}

function buildConfig() {
  return {
    mode: "production",
    target: "node",
    entry: { host: entry },
    output: {
      path: outDir,
      filename: "[name].mjs",
      module: true,
      chunkFormat: "module",
      clean: false,
    },
    experiments: { outputModule: true },
    resolve: {
      alias: { "@": root },
      extensions: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"],
      modules: [path.join(root, "node_modules"), "node_modules"],
    },
    module: {
      rules: [
        {
          test: /\.[cm]?tsx?$/,
          use: [{ loader: loaderPath }],
          exclude: [/node_modules/],
        },
      ],
    },
    plugins: [new webpackModule.LimitChunkCountPlugin({ maxChunks: 1 })],
    externals: externalsFor(SERVER_EXTERNAL_PACKAGES),
    optimization: { minimize: false, splitChunks: false, runtimeChunk: false, nodeEnv: false },
    devtool: false,
    performance: { hints: false },
    stats: "errors-warnings",
    node: { __dirname: false, __filename: false },
    infrastructureLogging: { level: "warn" },
  };
}

function run() {
  mkdirSync(outDir, { recursive: true });
  const compiler = webpack(buildConfig());
  return new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      if (error) {
        reject(error);
        return;
      }
      const info = stats.toJson({ errors: true, warnings: true });
      if (stats.hasErrors()) {
        reject(new Error(info.errors.map((entryError) => entryError.message ?? String(entryError)).join("\n")));
        return;
      }
      for (const warning of info.warnings ?? []) {
        console.warn(`[build-agent-host] ${warning.message ?? String(warning)}`);
      }
      compiler.close((closeError) => {
        if (closeError) reject(closeError);
        else resolve(path.join(outDir, "host.mjs"));
      });
    });
  });
}

run()
  .then((file) => {
    console.log(`[build-agent-host] wrote ${path.relative(root, file)}`);
  })
  .catch((error) => {
    console.error(`[build-agent-host] failed: ${error instanceof Error ? error.stack : String(error)}`);
    process.exitCode = 1;
  });
