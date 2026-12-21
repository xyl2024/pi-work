import { realpathSync } from "node:fs";
import { join } from "node:path";
import { ADDITIONAL_TOOLS_NOTE, PI_PREAMBLE } from "../../shared/system-prompt-segments";
import type { SystemPromptContextFile, SystemPromptSkill } from "./renderer";
import { toolPromptContribution } from "./tool-contributions";
import { toolAppendedGuidelines, type ToolGuidanceOptions } from "./tool-guidance";

export { PI_PREAMBLE };

const PI_DOCS_LAYOUT = {
  readme: "README.md",
  docs: "docs",
  examples: "examples",
} as const;

const docsRootCache = new Map<string, string>();

function appRoot(): string {
  return (process.env.PI_WORK_APP_ROOT ?? "").trim() || process.cwd();
}

function piDocsPackageRoot(): string {
  const root = appRoot();
  const cached = docsRootCache.get(root);
  if (cached) return cached;
  const candidate = join(root, "node_modules", "@earendil-works", "pi-coding-agent");
  let resolved = candidate;
  try {
    resolved = realpathSync(candidate);
  } catch {}
  docsRootCache.set(root, resolved);
  return resolved;
}

export function renderToolPromptEntry(name: string, guidance: ToolGuidanceOptions): string | null {
  const body = renderToolPromptBody(name, guidance);
  return body === null ? null : `## ${name}\n\n${body}`;
}

export function renderToolPromptBody(name: string, guidance: ToolGuidanceOptions): string | null {
  const contribution = toolPromptContribution(name);
  if (!contribution?.snippet) return null;
  const lines = [contribution.snippet];
  const guidelines = [...contribution.guidelines, ...toolAppendedGuidelines(name, guidance)];
  if (guidelines.length > 0) {
    lines.push("");
    for (const guideline of guidelines) {
      const [first, ...rest] = guideline.split("\n");
      lines.push(`- ${first}`, ...rest);
    }
  }
  return lines.join("\n");
}

export function renderToolsSection(tools: readonly string[], guidance: ToolGuidanceOptions): string {
  const blocks: string[] = [];
  for (const name of tools) {
    const entry = renderToolPromptEntry(name, guidance);
    if (entry) blocks.push(entry);
  }
  const list = blocks.length > 0 ? blocks.join("\n\n") : "(none)";
  return `${list}\n\n${ADDITIONAL_TOOLS_NOTE}`;
}

export function renderRulesSection(tools: readonly string[], promptGuidelines: readonly string[] = []): string {
  const rules: string[] = [];
  const seen = new Set<string>();
  const addRule = (rule: string) => {
    const normalized = rule.trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    rules.push(normalized);
  };
  const hasBash = tools.includes("bash");
  const hasPowerShell = tools.includes("powershell");
  const hasGrep = tools.includes("grep");
  const hasFind = tools.includes("find");
  const hasLs = tools.includes("ls");
  if ((hasBash || hasPowerShell) && !hasGrep && !hasFind && !hasLs) {
    if (hasBash && hasPowerShell) {
      addRule("Use bash or PowerShell for file operations like listing, searching, and finding files");
    } else if (hasPowerShell) {
      addRule("Use PowerShell for file operations like listing, searching, and finding files");
    } else {
      addRule("Use bash for file operations like ls, rg, find");
    }
  }
  for (const rule of promptGuidelines) addRule(rule);
  addRule("Be concise in your responses");
  addRule("Show file paths clearly when working with files");
  return rules.map((rule) => `- ${rule}`).join("\n");
}

export function renderDocsSection(): string {
  const root = piDocsPackageRoot();
  const readmePath = join(root, PI_DOCS_LAYOUT.readme);
  const docsPath = join(root, PI_DOCS_LAYOUT.docs);
  const examplesPath = join(root, PI_DOCS_LAYOUT.examples);
  return `Pi documentation (read only when the user asks about the harness itself, its SDK, extensions, themes, skills, or TUI):
- Main documentation: ${readmePath}
- Additional docs: ${docsPath}
- Examples: ${examplesPath} (extensions, custom tools, SDK)
- When reading pi docs or examples, resolve docs/... under Additional docs and examples/... under Examples, not the current working directory
- When asked about: extensions (docs/extensions.md, examples/extensions/), themes (docs/themes.md), skills (docs/skills.md), prompt templates (docs/prompt-templates.md), TUI components (docs/tui.md), keybindings (docs/keybindings.md), SDK integrations (docs/sdk.md), custom providers (docs/custom-provider.md), adding models (docs/models.md), packages (docs/packages.md), environment variables (docs/environment-variables.md), MCP servers (docs/mcp.md), codemode scripts and non-LLM models such as classifiers and image models (docs/codemode.md)
- Before implementing harness changes, read the relevant docs and examples in full, following related cross-references.`;
}

export function renderProjectContextSection(contextFiles: readonly SystemPromptContextFile[]): string {
  return [
    "Project-specific instructions and guidelines:",
    ...contextFiles.map(
      ({ path, content }) => `<project_instructions path="${path}">\n${content}\n</project_instructions>`,
    ),
  ].join("\n\n");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

type SkillFileReadTool = "read" | "bash" | "indirect";

function selectSkillFileReadTool(
  declaredTools: readonly string[],
  selectedTools: readonly string[] = declaredTools,
): SkillFileReadTool | undefined {
  const readers = ["read", "bash"] as const;
  const direct = readers.find((tool) => declaredTools.includes(tool));
  if (direct) return direct;
  return readers.some((tool) => selectedTools.includes(tool)) ? "indirect" : undefined;
}

export function formatSkillsSection(
  skills: readonly SystemPromptSkill[],
  declaredTools: readonly string[],
  selectedTools: readonly string[] = declaredTools,
): string | null {
  const fileReadTool = selectSkillFileReadTool(declaredTools, selectedTools);
  if (!fileReadTool || skills.length === 0) return null;
  const visibleSkills = skills.filter((skill) => !skill.disableModelInvocation);
  if (visibleSkills.length === 0) return null;
  const lines = [
    "\n\nThe following skills provide specialized instructions for specific tasks.",
    fileReadTool === "read"
      ? "Use the read tool to load a skill's file when the task matches its description."
      : fileReadTool === "bash"
        ? "Use bash to load a skill's file when the task matches its description."
        : "Load a skill's file when the task matches its description.",
    "Resolve relative paths against the skill's directory (parent of SKILL.md). Use absolute paths in tool calls.",
    "",
    "<available_skills>",
  ];
  for (const skill of visibleSkills) {
    lines.push("  <skill>");
    lines.push(`    <name>${escapeXml(skill.name)}</name>`);
    lines.push(`    <description>${escapeXml(skill.description)}</description>`);
    lines.push(`    <location>${escapeXml(skill.filePath)}</location>`);
    lines.push("  </skill>");
  }
  lines.push("</available_skills>");
  return lines.join("\n").trim();
}

export function normalizeCwd(cwd: string): string {
  return cwd.replace(/\\/g, "/");
}

export function wrapPromptSection(name: string, body: string): string {
  return `<${name}>\n${body}\n</${name}>`;
}
