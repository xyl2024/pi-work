import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const adrDir = path.join(repoRoot, "docs/adr");
const ADR_FILE = /^(\d{4})-[a-z0-9][a-z0-9-]*\.md$/;
const ADR_HEADING = /^# ADR-(\d{4})\b/;

type Adr = { file: string; number: number; heading: string };

function readAdrs(): Adr[] {
  return readdirSync(adrDir)
    .filter((file) => file.endsWith(".md"))
    .map((file) => {
      const matched = ADR_FILE.exec(file);
      return {
        file,
        number: matched ? Number(matched[1]) : Number.NaN,
        heading: readFileSync(path.join(adrDir, file), "utf8").split("\n", 1)[0],
      };
    });
}

const adrs = readAdrs();

describe("docs/adr numbering", () => {
  it("names every ADR NNNN-kebab-case.md", () => {
    expect(adrs.filter((adr) => Number.isNaN(adr.number)).map((adr) => adr.file)).toEqual([]);
  });

  it("uses each number once", () => {
    const seen = new Map<number, string[]>();
    for (const adr of adrs.filter((adr) => !Number.isNaN(adr.number))) {
      seen.set(adr.number, [...(seen.get(adr.number) ?? []), adr.file]);
    }
    const duplicated = [...seen].filter(([, files]) => files.length > 1);
    expect(duplicated).toEqual([]);
  });

  it("numbers ADRs without gaps from 0001", () => {
    const numbers = new Set(adrs.map((adr) => adr.number).filter((number) => !Number.isNaN(number)));
    const highest = Math.max(...numbers);
    const missing = Array.from({ length: highest }, (_, index) => index + 1).filter((number) => !numbers.has(number));
    expect(missing).toEqual([]);
  });

  it("keeps the heading number equal to the file number", () => {
    const mismatched = adrs
      .filter((adr) => !Number.isNaN(adr.number))
      .map((adr) => ({ adr, heading: ADR_HEADING.exec(adr.heading) }))
      .filter(({ adr, heading }) => heading !== null && Number(heading[1]) !== adr.number)
      .map(({ adr, heading }) => `${adr.file} 标题写的是 ADR-${heading?.[1]}`);
    expect(mismatched).toEqual([]);
  });
});
