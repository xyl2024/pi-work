// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SidebarSection } from "@/components/ui/SidebarSection";

const sessionSidebarSource = readFileSync(
  path.resolve(process.cwd(), "components/sessions/SessionSidebar.tsx"),
  "utf8",
);

interface SectionOptions {
  open?: boolean;
  grow?: number;
  contentHeight?: number;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function renderSection({ open = true, grow, contentHeight }: SectionOptions): void {
  act(() => {
    root.render(
      // eslint-disable-next-line react/no-children-prop
      createElement(SidebarSection, {
        title: "Sessions",
        open,
        onToggle: () => {},
        grow,
        contentHeight,
        children: createElement("div", null, "row"),
      }),
    );
  });
}

function section(): HTMLElement {
  return container.firstElementChild as HTMLElement;
}

function body(): HTMLElement {
  return section().querySelector("[data-section-body]") as HTMLElement;
}

function sectionChunks(): string[] {
  return sessionSidebarSource
    .split("<SidebarSection")
    .slice(1)
    .map((chunk) => chunk.split("</SidebarSection>")[0]);
}

describe("SidebarSection sizing", () => {
  it("lets the scroll viewport take the remaining height when no fixed content height is given", () => {
    renderSection({});
    expect(body().style.height).toBe("");
    expect(body().style.flexGrow).toBe("1");
    expect(body().style.flexBasis).toBe("0px");
  });

  it("keeps a fixed content height when one is given", () => {
    renderSection({ grow: 0, contentHeight: 220 });
    expect(body().style.height).toBe("220px");
  });

  it("stops growing and gives back all height once collapsed", () => {
    renderSection({ grow: 0, contentHeight: 220 });
    renderSection({ open: false, grow: 0, contentHeight: 220 });
    expect(section().style.flexGrow).toBe("0");
    expect(body().style.height).toBe("0px");
  });

  it("never grows once collapsed without a fixed content height", () => {
    renderSection({ open: false });
    expect(section().style.flexGrow).toBe("0");
  });
});

describe("SessionSidebar section sizing", () => {
  it("makes the sessions section elastic and the explorer fixed", () => {
    const chunks = sectionChunks();
    const sessions = chunks.find((chunk) => chunk.includes('t("Sessions")')) ?? "";
    const explorer = chunks.find((chunk) => chunk.includes('t("Explorer")')) ?? "";

    expect(sessions).not.toContain("contentHeight");
    expect(explorer).toMatch(/contentHeight=\{[A-Z_]+_PX\}/);
  });
});
