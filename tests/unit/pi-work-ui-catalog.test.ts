import { describe, expect, it } from "vitest";
import {
  PI_WORK_UI_CATALOG_COMPONENTS,
  PI_WORK_UI_CATALOG_GROUPS,
  PI_WORK_UI_CATALOG_REGENERATE_COMMAND,
  PI_WORK_UI_CATALOG_SOURCE,
  PI_WORK_UI_COMPONENT_COUNT,
  PI_WORK_UI_GROUP_NAMES,
  PI_WORK_UI_RETIRED_COMPONENTS,
  getPiWorkUiComponentSchemas,
  listPiWorkUiComponents,
} from "@/lib/shared/pi-work-ui-catalog";

describe("pi-work ui catalog list", () => {
  it("lists every component grouped in a stable order", () => {
    const first = listPiWorkUiComponents();
    expect(listPiWorkUiComponents()).toBe(first);

    expect(first).toContain(`${PI_WORK_UI_COMPONENT_COUNT} components`);
    expect(first).toContain("Layout");
    expect(first).toContain("Stack");
    expect(first).toContain("BarChart");
    expect(first).toContain("LineChart");
    expect(first).toContain("Card");
    expect(first).toContain("MetricIndicatorInline");
    expect(first).toContain("Timeline");

    const positions = PI_WORK_UI_GROUP_NAMES.map((name) => first.indexOf(`${name} (`));
    expect(positions.every((at) => at >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("stays short enough to be worth a tool call", () => {
    expect(listPiWorkUiComponents().length).toBeLessThan(1600);
  });
});

describe("pi-work ui catalog get_schema", () => {
  it("returns every requested signature in the asked order", () => {
    const result = getPiWorkUiComponentSchemas(["Card", "BarChart"]);
    const card = result.indexOf("### Card");
    const bar = result.indexOf("### BarChart");
    expect(card).toBeGreaterThanOrEqual(0);
    expect(bar).toBeGreaterThan(card);
    expect(result).toContain("Card(children: (CardHeader | Callout");
    expect(result).toContain("BarChart(labels: string[], series: Series[]");
    expect(result).toContain("Vertical bars");
  });

  it("says arguments go by position, so the model does not write name = value", () => {
    const result = getPiWorkUiComponentSchemas(["CardHeader"]);

    expect(result).toContain("Schema for 1 component");
    expect(result).toContain("positional");
    expect(result).toContain("name = value");
  });

  it("deduplicates repeated names", () => {
    const result = getPiWorkUiComponentSchemas(["Text", "Text", "Text"]);
    expect(result.split("### Text\n")).toHaveLength(2);
    expect(result).toContain("1 component");
  });

  it("keeps the first 12 names and names the ones it dropped", () => {
    const names = PI_WORK_UI_CATALOG_COMPONENTS.slice(0, 15).map((component) => component.name);
    const result = getPiWorkUiComponentSchemas(names);
    expect(result).toContain(`### ${names[11]}`);
    expect(result).not.toContain(`### ${names[12]}`);
    expect(result).toContain(`dropped ${names[12]}`);
    expect(result).toContain(names[14]);
  });

  it("has a definite answer for empty and unknown names", () => {
    expect(getPiWorkUiComponentSchemas([])).toContain("No component names");
    expect(getPiWorkUiComponentSchemas([""])).toContain("No component names");

    const unknown = getPiWorkUiComponentSchemas(["BarChat"]);
    expect(unknown).toContain('Unknown component "BarChat"');
    expect(unknown).toContain("BarChart");
  });

  it("still answers known names when some are unknown", () => {
    const result = getPiWorkUiComponentSchemas(["Card", "Nope"]);
    expect(result).toContain("### Card");
    expect(result).toContain('Unknown component "Nope"');
  });
});

describe("pi-work ui catalog data", () => {
  it("covers the whole exposed library exactly once", () => {
    expect(PI_WORK_UI_COMPONENT_COUNT).toBe(43);

    const grouped = PI_WORK_UI_CATALOG_GROUPS.flatMap((group) => group.components);
    expect(grouped).toHaveLength(PI_WORK_UI_COMPONENT_COUNT);
    expect(new Set(grouped).size).toBe(PI_WORK_UI_COMPONENT_COUNT);
    expect(grouped.sort()).toEqual(PI_WORK_UI_CATALOG_COMPONENTS.map((component) => component.name).sort());
  });

  it("keeps the retired components out of the exposed set", () => {
    expect(PI_WORK_UI_RETIRED_COMPONENTS).toContain("Modal");
    expect(PI_WORK_UI_RETIRED_COMPONENTS).toContain("Table");
    expect(PI_WORK_UI_RETIRED_COMPONENTS).toContain("Button");
    expect(PI_WORK_UI_RETIRED_COMPONENTS).toContain("IconText");

    const exposed = new Set(PI_WORK_UI_CATALOG_COMPONENTS.map((component) => component.name));
    expect(PI_WORK_UI_RETIRED_COMPONENTS.filter((name) => exposed.has(name))).toEqual([]);
    expect(listPiWorkUiComponents()).not.toContain("Table");
    expect(listPiWorkUiComponents()).not.toContain("Forms");
    expect(getPiWorkUiComponentSchemas(["Modal"])).toContain('Unknown component "Modal"');
  });

  it("carries the components the catalog adds on top of upstream", () => {
    const timeline = getPiWorkUiComponentSchemas(["Timeline", "TimelineItem"]);
    expect(timeline).toContain("Timeline(items: TimelineItem[])");
    expect(timeline).toContain("TimelineItem(time: string, title: string, details?: string, variant?:");
    expect(PI_WORK_UI_GROUP_NAMES).toContain("Layout");
  });

  it("points back at the script that generates it", () => {
    expect(PI_WORK_UI_CATALOG_SOURCE).toContain("library.ts");
    expect(PI_WORK_UI_CATALOG_REGENERATE_COMMAND).toContain("scripts/generate-pi-work-ui-catalog.mjs");
  });
});
