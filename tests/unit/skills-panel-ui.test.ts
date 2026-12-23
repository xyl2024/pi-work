// @vitest-environment jsdom

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  fetchSkills: vi.fn(),
  fetchSkillDetail: vi.fn(),
  fetchSkillSubFile: vi.fn(async () => ""),
  patchSkillInvocation: vi.fn(),
  downloadSkillZip: vi.fn(async () => {}),
}));

vi.mock("@/lib/client/skills-io", () => io);

import { I18nProvider } from "@/hooks/useI18n";
import { SkillsList } from "@/components/panels/skills/SkillsList";
import { SkillDetailPage } from "@/components/panels/skills/SkillDetailPage";
import { SkillsPanel } from "@/components/panels/SkillsPanel";
import { skillsPanel } from "@/lib/client/skills-panel";
import type { Skill } from "@/lib/shared/skills";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ALPHA: Skill = {
  name: "alpha",
  description: "Alpha handles release notes",
  filePath: "/skills/alpha/SKILL.md",
  baseDir: "/skills/alpha",
  disableModelInvocation: false,
  sourceInfo: { scope: "project" },
};

const BETA: Skill = {
  name: "beta",
  description: "Beta packages builds",
  filePath: "/skills/beta/SKILL.md",
  baseDir: "/skills/beta",
  disableModelInvocation: true,
  sourceInfo: { scope: "user" },
};

const GAMMA: Skill = {
  name: "gamma",
  description: "Gamma reaches every workspace",
  filePath: "/skills/gamma/SKILL.md",
  baseDir: "/skills/gamma",
  disableModelInvocation: false,
  sourceInfo: { scope: "pi-work" },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.removeItem("pi-locale");
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    width: 1000,
    height: 800,
    top: 0,
    left: 0,
    bottom: 800,
    right: 1000,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    value: vi.fn(),
    writable: true,
    configurable: true,
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  skillsPanel.release();
  io.fetchSkills.mockReset();
  io.fetchSkillDetail.mockReset();
  io.patchSkillInvocation.mockReset();
  io.downloadSkillZip.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  act(() => root.unmount());
  container.remove();
  skillsPanel.release();
});

async function render(element: ReactElement): Promise<void> {
  await act(async () => {
    root.render(createElement(I18nProvider, null, element));
  });
}

function seedSkills(skills: Skill[]): void {
  skillsPanel.patch({
    cwd: "/repo",
    loading: false,
    loaded: true,
    loadError: null,
    skills,
    selectedFilePath: null,
  });
}

function detailFor(skill: Skill) {
  return {
    content: "---\nname: alpha\n---\n# alpha",
    directory: skill.baseDir,
    files: [],
    meta: { name: skill.name, description: skill.description },
  };
}

describe("the skills list rows", () => {
  it("shows the name with its initial icon and leaves the toggle out of the list", async () => {
    seedSkills([ALPHA, BETA]);

    await render(createElement(SkillsList));

    const alphaRow = container.querySelector<HTMLElement>('[data-main-view-row="/skills/alpha/SKILL.md"]');
    const betaRow = container.querySelector<HTMLElement>('[data-main-view-row="/skills/beta/SKILL.md"]');
    expect(alphaRow?.textContent).toContain("alpha");
    expect(alphaRow?.querySelector("[data-skill-icon]")?.textContent).toBe("A");
    expect(betaRow?.textContent).toContain("beta");
    expect(betaRow?.querySelector("[data-skill-icon]")?.textContent).toBe("B");
    expect(container.querySelector('[role="switch"]')).toBeNull();
    expect(betaRow?.textContent).toContain("Manual call");
  });
});

describe("the skills overview", () => {
  it("reloads the skills whenever the panel is entered again", async () => {
    io.fetchSkills.mockResolvedValue([ALPHA]);

    await render(createElement(SkillsPanel, { cwd: "/repo" }));
    expect(container.querySelectorAll("[data-skill-card]")).toHaveLength(1);

    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    io.fetchSkills.mockResolvedValue([ALPHA, BETA]);

    await render(createElement(SkillsPanel, { cwd: "/repo" }));
    await vi.waitFor(() => expect(container.querySelectorAll("[data-skill-card]")).toHaveLength(2));
  });

  it("groups the cards by scope in the same order as the list", async () => {
    io.fetchSkills.mockResolvedValue([ALPHA, BETA, GAMMA]);

    await render(createElement(SkillsPanel, { cwd: "/repo" }));

    const sections = [...container.querySelectorAll("section")];
    expect(
      sections.map((section) => section.querySelector("[data-skill-card]")?.getAttribute("data-skill-card")),
    ).toEqual([GAMMA.filePath, ALPHA.filePath, BETA.filePath]);
    expect(sections[0].textContent).toContain("pi-work");
    expect(sections[1].textContent).toContain("project");
    expect(sections[2].textContent).toContain("global");
  });

  it("opens on cards with icon, name and description and switches to the split view on click", async () => {
    io.fetchSkills.mockResolvedValue([ALPHA, BETA]);
    io.fetchSkillDetail.mockResolvedValue(detailFor(ALPHA));

    await render(createElement(SkillsPanel, { cwd: "/repo" }));

    const cards = [...container.querySelectorAll<HTMLElement>("[data-skill-card]")];
    expect(cards.map((card) => card.getAttribute("data-skill-card"))).toEqual([ALPHA.filePath, BETA.filePath]);
    expect(cards[0].textContent).toContain("alpha");
    expect(cards[0].textContent).toContain(ALPHA.description);
    expect(cards[0].querySelector("[data-skill-icon]")?.textContent).toBe("A");
    expect(cards[1].textContent).toContain(BETA.description);
    expect(cards[1].querySelector("[data-skill-icon]")?.textContent).toBe("B");
    expect(container.querySelector("[data-main-view-row]")).toBeNull();
    expect(container.querySelector('[role="switch"]')).toBeNull();

    await act(async () => {
      cards[0].click();
    });

    expect(container.querySelector("[data-skill-card]")).toBeNull();
    expect(container.querySelectorAll("[data-main-view-row]")).toHaveLength(2);
    expect(container.querySelector('[data-main-view-row="/skills/alpha/SKILL.md"]')).not.toBeNull();
    expect(skillsPanel.get().selectedFilePath).toBe(ALPHA.filePath);
  });

  it("returns to the cards from the split view", async () => {
    io.fetchSkills.mockResolvedValue([ALPHA, BETA]);
    io.fetchSkillDetail.mockResolvedValue(detailFor(ALPHA));
    await render(createElement(SkillsPanel, { cwd: "/repo" }));

    await act(async () => {
      container.querySelector<HTMLElement>("[data-skill-card]")?.click();
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    });

    expect(container.querySelectorAll("[data-skill-card]")).toHaveLength(2);
    expect(skillsPanel.get().selectedFilePath).toBeNull();
  });
});

describe("the skill detail page", () => {
  it("keeps the invocation toggle", async () => {
    io.fetchSkillDetail.mockResolvedValue(detailFor(ALPHA));
    seedSkills([ALPHA]);

    await render(createElement(SkillDetailPage, { filePath: ALPHA.filePath }));
    await vi.waitFor(() => expect(container.querySelector('[role="switch"]')).not.toBeNull());

    const toggle = container.querySelector<HTMLButtonElement>('[role="switch"]');
    expect(toggle?.getAttribute("aria-checked")).toBe("true");
  });

  it("exports the skill zip from the detail header", async () => {
    io.fetchSkillDetail.mockResolvedValue(detailFor(ALPHA));
    seedSkills([ALPHA]);

    await render(createElement(SkillDetailPage, { filePath: ALPHA.filePath }));
    const button = container.querySelector<HTMLButtonElement>('button[aria-label="Export skill"]');
    expect(button).not.toBeNull();

    await act(async () => {
      button?.click();
    });

    await vi.waitFor(() => expect(io.downloadSkillZip).toHaveBeenCalledWith("/repo", ALPHA.filePath));
  });

  it("shows the export failure in place", async () => {
    io.fetchSkillDetail.mockResolvedValue(detailFor(ALPHA));
    io.downloadSkillZip.mockRejectedValue(new Error("zip failed"));
    seedSkills([ALPHA]);

    await render(createElement(SkillDetailPage, { filePath: ALPHA.filePath }));
    const button = container.querySelector<HTMLButtonElement>('button[aria-label="Export skill"]');

    await act(async () => {
      button?.click();
    });

    await vi.waitFor(() => expect(container.textContent).toContain("zip failed"));
  });
});
