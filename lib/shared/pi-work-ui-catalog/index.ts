import {
  PI_WORK_UI_CATALOG_COMPONENTS,
  PI_WORK_UI_CATALOG_GROUPS,
  PI_WORK_UI_CATALOG_ROOT,
} from "./catalog.generated";
import { PI_WORK_UI_COMPONENT_TERMS, PI_WORK_UI_GROUP_TERMS } from "./chinese-terms";
import { describeUnknownPiWorkUiComponent } from "./similar";
import type { PiWorkUiCatalogComponent } from "./types";

export {
  PI_WORK_UI_CATALOG_COMPONENTS,
  PI_WORK_UI_CATALOG_GROUPS,
  PI_WORK_UI_CATALOG_REGENERATE_COMMAND,
  PI_WORK_UI_CATALOG_ROOT,
  PI_WORK_UI_CATALOG_SOURCE,
} from "./catalog.generated";
export type { PiWorkUiCatalogComponent, PiWorkUiCatalogGroup, PiWorkUiCatalogParam } from "./types";

export const PI_WORK_UI_GROUP_NAMES: readonly string[] = PI_WORK_UI_CATALOG_GROUPS.map((group) => group.name);

export const PI_WORK_UI_COMPONENT_COUNT = PI_WORK_UI_CATALOG_COMPONENTS.length;

export function listPiWorkUiComponents(): string {
  const lines = [
    `Pi Work UI: ${PI_WORK_UI_COMPONENT_COUNT} components in ${PI_WORK_UI_CATALOG_GROUPS.length} groups, OpenUI Lang. Root: ${PI_WORK_UI_CATALOG_ROOT}.`,
  ];
  for (const group of PI_WORK_UI_CATALOG_GROUPS) {
    lines.push(`${group.name} (${group.components.length}): ${group.components.join(", ")}`);
  }
  lines.push("Use search for a keyword, get_schema for full signatures.");
  return lines.join("\n");
}

export const PI_WORK_UI_SEARCH_LIMIT = 20;

function briefSignature(component: PiWorkUiCatalogComponent): string {
  const params = component.params.map((param) => (param.required ? param.name : `${param.name}?`));
  return `${component.name}(${params.join(", ")})`;
}

function searchableText(component: PiWorkUiCatalogComponent): string {
  return [
    component.name,
    component.group,
    component.description,
    PI_WORK_UI_GROUP_TERMS[component.group] ?? "",
    PI_WORK_UI_COMPONENT_TERMS[component.name] ?? "",
  ]
    .join(" ")
    .toLowerCase();
}

export function searchPiWorkUiComponents(query: string): string {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return 'Missing query. Pass a short keyword such as "chart", "table", "form" or "图表".';
  }

  const matches = PI_WORK_UI_CATALOG_COMPONENTS.filter((component) =>
    searchableText(component).includes(needle),
  );

  if (matches.length === 0) {
    return `No components match "${needle}". Call list to see all ${PI_WORK_UI_COMPONENT_COUNT} component names.`;
  }

  const shown = matches.slice(0, PI_WORK_UI_SEARCH_LIMIT);

  const lines = [`${matches.length} component${matches.length === 1 ? "" : "s"} match "${needle}":`];
  for (const component of shown) {
    lines.push(
      `${component.name} (${component.group}): ${briefSignature(component)} — ${component.description}`,
    );
  }
  if (matches.length > shown.length) {
    lines.push(`… ${matches.length - shown.length} more; refine the query.`);
  }
  return lines.join("\n");
}

export const PI_WORK_UI_SCHEMA_NAME_LIMIT = 12;

export function getPiWorkUiComponentSchemas(names: readonly string[]): string {
  const requested: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (name !== "" && !requested.includes(name)) requested.push(name);
  }

  if (requested.length === 0) {
    return 'No component names given. Pass names: ["BarChart", "Table"], or run list / search first.';
  }

  const byName = new Map(PI_WORK_UI_CATALOG_COMPONENTS.map((component) => [component.name, component]));
  const known = requested.filter((name) => byName.has(name)).slice(0, PI_WORK_UI_SCHEMA_NAME_LIMIT);
  const unknown = requested.filter((name) => !byName.has(name));

  const lines = [`Schema for ${known.length} component${known.length === 1 ? "" : "s"}.`];
  for (const name of known) {
    const component = byName.get(name)!;
    lines.push("", `### ${name}`, component.signature, component.description);
  }

  const knownTotal = requested.filter((name) => byName.has(name)).length;
  if (knownTotal > known.length) {
    const dropped = requested.filter((name) => byName.has(name)).slice(PI_WORK_UI_SCHEMA_NAME_LIMIT);
    lines.push(
      "",
      `Only the first ${PI_WORK_UI_SCHEMA_NAME_LIMIT} of ${knownTotal} names are returned; dropped ${dropped.join(", ")}. Ask for the rest in another call.`,
    );
  }

  for (const name of unknown) lines.push("", describeUnknownPiWorkUiComponent(name).message);

  return lines.join("\n");
}
