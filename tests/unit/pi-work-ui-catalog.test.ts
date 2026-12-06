import { describe, expect, it } from "vitest";
import { PI_WORK_UI_COMPONENT_TERMS, PI_WORK_UI_GROUP_TERMS } from "@/lib/shared/pi-work-ui-catalog/chinese-terms";
import {
  PI_WORK_UI_CATALOG_COMPONENTS,
  PI_WORK_UI_CATALOG_GROUPS,
  PI_WORK_UI_CATALOG_REGENERATE_COMMAND,
  PI_WORK_UI_CATALOG_SOURCE,
  PI_WORK_UI_COMPONENT_COUNT,
  PI_WORK_UI_GROUP_NAMES,
  PI_WORK_UI_SEARCH_LIMIT,
  getPiWorkUiComponentSchemas,
  listPiWorkUiComponents,
  searchPiWorkUiComponents,
} from "@/lib/shared/pi-work-ui-catalog";

describe("pi-work ui catalog list", () => {
  it("lists every component grouped in a stable order", () => {
    const first = listPiWorkUiComponents();
    expect(listPiWorkUiComponents()).toBe(first);

    expect(first).toContain(`${PI_WORK_UI_COMPONENT_COUNT} components`);
    expect(first).toContain("Layout");
    expect(first).toContain("Stack");
    expect(first).toContain("BarChart");
    expect(first).toContain("EditableTable");
    expect(first).toContain("OptionCards");
    expect(first).toContain("MetricIndicatorInline");

    const positions = PI_WORK_UI_GROUP_NAMES.map((name) => first.indexOf(`${name} (`));
    expect(positions.every((at) => at >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("stays short enough to be worth a tool call", () => {
    expect(listPiWorkUiComponents().length).toBeLessThan(1600);
  });
});

describe("pi-work ui catalog search", () => {
  it("matches chinese purposes", () => {
    expect(searchPiWorkUiComponents("表格")).toContain("EditableTable (Tables)");
    expect(searchPiWorkUiComponents("表单")).toContain("Form (Forms)");
    expect(searchPiWorkUiComponents("图表")).toContain("BarChart (Charts (2D))");
    expect(searchPiWorkUiComponents("饼图")).toContain("PieChart (Charts (1D))");
    expect(searchPiWorkUiComponents("按钮")).toContain("Button (Buttons)");
  });

  it("matches english names and descriptions regardless of case", () => {
    expect(searchPiWorkUiComponents("bar")).toContain("BarChart (Charts (2D))");
    expect(searchPiWorkUiComponents("BAR")).toBe(searchPiWorkUiComponents("bar"));
    expect(searchPiWorkUiComponents("vertical bars")).toContain("BarChart");
  });

  it("returns name, group, brief signature and one-line purpose per hit", () => {
    const result = searchPiWorkUiComponents("BarChart");
    const line = result.split("\n").find((entry) => entry.startsWith("BarChart ("));
    expect(line).toBeTruthy();
    expect(line).toContain("BarChart(labels, series");
    expect(line).toContain("Vertical bars");
    expect(result).toContain("BarChart (Charts (2D))");
    expect(result.split("\n")[0]).toBe('3 components match "barchart":');
    expect(searchPiWorkUiComponents("EditableTable").split("\n")[0]).toBe(
      '1 component match "editabletable":',
    );
  });

  it("caps long result lists and says how many were left out", () => {
    const result = searchPiWorkUiComponents("a");
    const hits = result.split("\n").filter((entry) => entry.includes(" ("));
    expect(hits.length).toBeLessThanOrEqual(PI_WORK_UI_SEARCH_LIMIT);
    expect(result).toMatch(/\d+ more/);
  });

  it("has a definite answer for empty and unmatched queries", () => {
    expect(searchPiWorkUiComponents("   ")).toContain("Missing query");
    expect(searchPiWorkUiComponents("zzzzzz")).toContain('No components match "zzzzzz"');
    expect(searchPiWorkUiComponents("zzzzzz")).toContain("list");
  });
});

describe("pi-work ui catalog get_schema", () => {
  it("returns every requested signature in the asked order", () => {
    const result = getPiWorkUiComponentSchemas(["Table", "BarChart"]);
    const table = result.indexOf("### Table");
    const bar = result.indexOf("### BarChart");
    expect(table).toBeGreaterThanOrEqual(0);
    expect(bar).toBeGreaterThan(table);
    expect(result).toContain("Table(columns: Col[])");
    expect(result).toContain("BarChart(labels: string[], series: Series[]");
    expect(result).toContain("Vertical bars");
  });

  it("deduplicates repeated names", () => {
    const result = getPiWorkUiComponentSchemas(["Tag", "Tag", "Tag"]);
    expect(result.split("### Tag\n")).toHaveLength(2);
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
    expect(unknown).toContain('Unknown component: "BarChat"');
    expect(unknown).toContain("BarChart");
  });

  it("still answers known names when some are unknown", () => {
    const result = getPiWorkUiComponentSchemas(["Table", "Nope"]);
    expect(result).toContain("### Table");
    expect(result).toContain('Unknown component: "Nope"');
  });
});

describe("pi-work ui catalog data", () => {
  it("covers the whole openui library exactly once", () => {
    expect(PI_WORK_UI_COMPONENT_COUNT).toBe(82);
    expect(Object.keys(PI_WORK_UI_COMPONENT_TERMS).sort()).toEqual(
      PI_WORK_UI_CATALOG_COMPONENTS.map((component) => component.name).sort(),
    );

    const grouped = PI_WORK_UI_CATALOG_GROUPS.flatMap((group) => group.components);
    expect(grouped).toHaveLength(PI_WORK_UI_COMPONENT_COUNT);
    expect(new Set(grouped).size).toBe(PI_WORK_UI_COMPONENT_COUNT);
    for (const group of PI_WORK_UI_CATALOG_GROUPS) {
      expect(PI_WORK_UI_GROUP_TERMS[group.name]).toBeTruthy();
    }
  });

  it("points back at the script that generates it", () => {
    expect(PI_WORK_UI_CATALOG_SOURCE).toContain("openuiLibrary");
    expect(PI_WORK_UI_CATALOG_REGENERATE_COMMAND).toContain("scripts/generate-pi-work-ui-catalog.mjs");
  });
});
