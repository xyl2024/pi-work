import { describe, expect, it } from "vitest";
import { hardenSoftBreaks } from "@/lib/client/markdown-breaks";

describe("hardenSoftBreaks", () => {
  it("turns every non-blank line into a markdown hard break", () => {
    expect(hardenSoftBreaks("line1\nline2")).toBe("line1  \nline2  ");
  });

  it("leaves blank lines as they are", () => {
    expect(hardenSoftBreaks("para one\n\npara two")).toBe("para one  \n\npara two  ");
  });

  it("keeps fenced code verbatim", () => {
    const text = "steps\n\n```ts\nconst a = 1;\nconst b = 2;\n```\ndone";
    expect(hardenSoftBreaks(text)).toBe("steps  \n\n```ts\nconst a = 1;\nconst b = 2;\n```\ndone  ");
  });

  it("does not double the spaces of a line that already breaks hard", () => {
    expect(hardenSoftBreaks("line1  \nline2")).toBe("line1  \nline2  ");
  });

  it("normalizes CRLF input", () => {
    expect(hardenSoftBreaks("a\r\nb")).toBe("a  \nb  ");
  });

  it("leaves an empty string alone", () => {
    expect(hardenSoftBreaks("")).toBe("");
  });
});
