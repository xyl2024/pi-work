#!/usr/bin/env node
import { writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { openuiLibrary } = require("@openuidev/react-ui/genui-lib");

const spec = openuiLibrary.toSpec();
const schema = openuiLibrary.toJSONSchema();

function paramsOf(name) {
  const def = schema.$defs[name];
  if (!def || !def.properties) return [];
  const required = new Set(def.required || []);
  return Object.keys(def.properties).map((param) => ({ name: param, required: required.has(param) }));
}

function buildCatalog() {
  const grouped = new Set();
  const groups = [];
  for (const group of spec.componentGroups || []) {
    const components = [];
    for (const name of group.components) {
      const defined = spec.components[name];
      if (!defined) continue;
      grouped.add(name);
      components.push(name);
    }
    groups.push({ name: group.name, components });
  }

  const ungrouped = Object.keys(spec.components)
    .filter((name) => !grouped.has(name))
    .sort();
  if (ungrouped.length > 0) groups.push({ name: "Ungrouped", components: ungrouped });

  const components = groups
    .flatMap((group) => group.components.map((name) => ({ name, group: group.name })))
    .map(({ name, group }) => {
      const defined = spec.components[name];
      const jsonDef = schema.$defs[name] || {};
      return {
        name,
        group,
        signature: defined.signature,
        description: defined.description || jsonDef.description || "",
        params: paramsOf(name),
      };
    });

  return { root: spec.root || "", groups, components };
}

function renderModule(catalog) {
  const provenance = [
    'export const PI_WORK_UI_CATALOG_SOURCE = "@openuidev/react-ui openuiLibrary.toSpec()";',
    'export const PI_WORK_UI_CATALOG_REGENERATE_COMMAND = "node scripts/generate-pi-work-ui-catalog.mjs";',
    `export const PI_WORK_UI_CATALOG_ROOT = ${JSON.stringify(catalog.root)};`,
  ].join("\n");

  const groups = `export const PI_WORK_UI_CATALOG_GROUPS: PiWorkUiCatalogGroup[] = ${JSON.stringify(catalog.groups, null, 2)};`;

  const components = `export const PI_WORK_UI_CATALOG_COMPONENTS: PiWorkUiCatalogComponent[] = ${JSON.stringify(catalog.components, null, 2)};`;

  return [
    'import type { PiWorkUiCatalogComponent, PiWorkUiCatalogGroup } from "./types";',
    "",
    provenance,
    "",
    groups,
    "",
    components,
    "",
  ].join("\n");
}

const catalog = buildCatalog();
const target = join(root, "lib/shared/pi-work-ui-catalog/catalog.generated.ts");
writeFileSync(target, renderModule(catalog));
console.log(
  `Generated catalog.generated.ts with ${catalog.components.length} components in ${catalog.groups.length} groups.`,
);
