#!/usr/bin/env node
import { writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

await import(pathToFileURL(join(root, "scripts/ts-source-hooks.mjs")).href);
const { piWorkUiRenderLibrary, PI_WORK_UI_CUSTOM_GROUP_NAMES } = await import(
  pathToFileURL(join(root, "lib/shared/pi-work-ui-catalog/library.ts")).href
);

const RETIRED_COMPONENTS = [
  "Modal",
  "TextContent",
  "MarkDownRenderer",
  "CodeBlock",
  "InlineHeader",
  "Table",
  "Col",
  "EditableTable",
  "Form",
  "FormControl",
  "Label",
  "Input",
  "TextArea",
  "Select",
  "SelectItem",
  "DatePicker",
  "Slider",
  "CheckBoxGroup",
  "CheckBoxItem",
  "RadioGroup",
  "RadioItem",
  "SwitchGroup",
  "SwitchItem",
  "Chips",
  "ChipItem",
  "OptionCards",
  "OptionCard",
  "Button",
  "Buttons",
  "IconButton",
  "TagBlock",
  "Tag",
  "Icon",
  "EntityList",
  "ListBlock",
  "ListItem",
];

const BLOCKED_REMOVAL = /Cannot remove "([^"]+)": it is the only type allowed in (\w+)\./;

function withoutRetiredComponents(library) {
  const retired = [...RETIRED_COMPONENTS];
  for (;;) {
    try {
      return { library: library.extend({ components: { remove: retired } }), retired };
    } catch (error) {
      const blocked = BLOCKED_REMOVAL.exec(error instanceof Error ? error.message : String(error));
      if (blocked === null) throw error;
      retired.push(blocked[2]);
    }
  }
}

const { library, retired } = withoutRetiredComponents(piWorkUiRenderLibrary);
const spec = library.toSpec();
const schema = library.toJSONSchema();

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
  for (const [name, groupName] of Object.entries(PI_WORK_UI_CUSTOM_GROUP_NAMES)) {
    const target = groups.find((group) => group.name === groupName);
    if (target) target.components.push(name);
  }
  const strays = ungrouped.filter((name) => !(name in PI_WORK_UI_CUSTOM_GROUP_NAMES));
  if (strays.length > 0) groups.push({ name: "Ungrouped", components: strays });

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
    'export const PI_WORK_UI_CATALOG_SOURCE = "lib/shared/pi-work-ui-catalog/library.ts extend(openuiLibrary).toSpec()";',
    'export const PI_WORK_UI_CATALOG_REGENERATE_COMMAND = "node scripts/generate-pi-work-ui-catalog.mjs";',
    `export const PI_WORK_UI_CATALOG_ROOT = ${JSON.stringify(catalog.root)};`,
  ].join("\n");

  const retiredNames = `export const PI_WORK_UI_RETIRED_COMPONENTS: string[] = ${JSON.stringify(retired, null, 2)};`;

  const groups = `export const PI_WORK_UI_CATALOG_GROUPS: PiWorkUiCatalogGroup[] = ${JSON.stringify(catalog.groups, null, 2)};`;

  const components = `export const PI_WORK_UI_CATALOG_COMPONENTS: PiWorkUiCatalogComponent[] = ${JSON.stringify(catalog.components, null, 2)};`;

  return [
    'import type { PiWorkUiCatalogComponent, PiWorkUiCatalogGroup } from "./types";',
    "",
    provenance,
    "",
    retiredNames,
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
  `Generated catalog.generated.ts with ${catalog.components.length} components in ${catalog.groups.length} groups (${retired.length} retired).`,
);
