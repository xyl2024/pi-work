import { describe, expect, it } from "vitest";
import { fileKindOf } from "@/lib/shared/file-kind";

describe("fileKindOf", () => {
  it("sorts source files into code", () => {
    expect(fileKindOf("a.ts")).toBe("code");
    expect(fileKindOf("Page.tsx")).toBe("code");
    expect(fileKindOf("main.py")).toBe("code");
    expect(fileKindOf("style.scss")).toBe("code");
    expect(fileKindOf("run.sh")).toBe("code");
  });

  it("sorts prose into doc", () => {
    expect(fileKindOf("README.md")).toBe("doc");
    expect(fileKindOf("notes.txt")).toBe("doc");
    expect(fileKindOf("spec.pdf")).toBe("doc");
    expect(fileKindOf("LICENSE")).toBe("doc");
  });

  it("sorts structured payloads into data", () => {
    expect(fileKindOf("package.json")).toBe("data");
    expect(fileKindOf("ci.yml")).toBe("data");
    expect(fileKindOf("Cargo.toml")).toBe("data");
    expect(fileKindOf("rows.csv")).toBe("data");
    expect(fileKindOf(".gitignore")).toBe("data");
  });

  it("sorts pictures and archives", () => {
    expect(fileKindOf("logo.svg")).toBe("image");
    expect(fileKindOf("shot.PNG")).toBe("image");
    expect(fileKindOf("bundle.tgz")).toBe("archive");
    expect(fileKindOf("release.zip")).toBe("archive");
  });

  it("knows extensionless build files", () => {
    expect(fileKindOf("Dockerfile")).toBe("code");
    expect(fileKindOf("Makefile")).toBe("code");
  });

  it("falls back to other", () => {
    expect(fileKindOf("model.bin")).toBe("other");
    expect(fileKindOf("a.")).toBe("other");
  });
});
