// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SidebarSection } from "@/components/ui/SidebarSection";
import {
  EXPLORER_CONTENT_HEIGHT_PX,
  SIDEBAR_SECTION_SIZING,
  explorerSizing,
  type SidebarSectionSizing,
} from "@/lib/shared/sidebar-section";

interface SectionOptions extends SidebarSectionSizing {
  open?: boolean;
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
  it("makes the sessions section elastic", () => {
    renderSection(SIDEBAR_SECTION_SIZING.sessions);
    expect(body().style.height).toBe("");
    expect(body().style.flexGrow).toBe("1");
    expect(section().style.flexGrow).toBe("1");
  });

  it("keeps the explorer at its own fixed height", () => {
    renderSection(SIDEBAR_SECTION_SIZING.explorer);
    expect(body().style.height).toBe(`${EXPLORER_CONTENT_HEIGHT_PX}px`);
    expect(section().style.flexGrow).toBe("0");
  });

  it("gives the explorer the remaining height once sessions take no space", () => {
    renderSection(explorerSizing(false));
    expect(body().style.height).toBe("");
    expect(body().style.flexGrow).toBe("1");
    expect(section().style.flexGrow).toBe("1");
  });

  it("leaves the explorer fixed while sessions take space", () => {
    renderSection(explorerSizing(true));
    expect(body().style.height).toBe(`${EXPLORER_CONTENT_HEIGHT_PX}px`);
    expect(section().style.flexGrow).toBe("0");
  });
});
