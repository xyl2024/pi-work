import { createRequire, registerHooks } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const transpileTypeScript = require("./ts-transpile-loader.cjs");

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const EXTENSIONS = [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"];

function resolveSourceFile(base) {
  const candidates = [
    base,
    ...EXTENSIONS.map((extension) => base + extension),
    ...EXTENSIONS.map((extension) => path.join(base, `index${extension}`)),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function resolveFrom(parentURL, specifier) {
  const base = specifier.startsWith("@/")
    ? path.join(ROOT, specifier.slice(2))
    : path.resolve(path.dirname(fileURLToPath(parentURL)), specifier);
  const file = resolveSourceFile(base);
  return file ? pathToFileURL(file).href : null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const isPath = specifier.startsWith("./")
      || specifier.startsWith("../")
      || specifier.startsWith("@/")
      || specifier.startsWith("/");
    if (!isPath || !context.parentURL) return nextResolve(specifier, context);
    const resolved = resolveFrom(context.parentURL, specifier);
    return resolved ? { url: resolved, shortCircuit: true } : nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (!url.includes(".") || (!url.endsWith(".ts") && !url.endsWith(".tsx"))) return nextLoad(url, context);
    const file = fileURLToPath(url);
    return {
      format: "module",
      source: transpileTypeScript.call({ resourcePath: file }, readFileSync(file, "utf8")),
      shortCircuit: true,
    };
  },
});
