import { getDocsPath, getExamplesPath, getReadmePath } from "@earendil-works/pi-coding-agent";
import type { SystemPromptContextFile, SystemPromptSkill } from "./renderer";
import { toolPromptContribution } from "./tool-contributions";

export const PI_PREAMBLE =
  "You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.";

export function renderToolsSection(tools: readonly string[]): string {
  const visibleTools = tools.filter((name) => Boolean(toolPromptContribution(name)?.snippet));
  const list =
    visibleTools.length > 0
      ? visibleTools.map((name) => `- ${name}: ${toolPromptContribution(name)!.snippet}`).join("\n")
      : "(none)";
  return `${list}\n\nAdditional tools may be available.`;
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
  for (const name of tools) {
    for (const rule of toolPromptContribution(name)?.guidelines ?? []) addRule(rule);
  }
  for (const rule of promptGuidelines) addRule(rule);
  addRule("Be concise in your responses");
  addRule("Show file paths clearly when working with files");
  return rules.map((rule) => `- ${rule}`).join("\n");
}

export function renderDocsSection(): string {
  return `Pi documentation (read only when the user asks about the harness itself, its SDK, extensions, themes, skills, or TUI):
- Main documentation: ${getReadmePath()}
- Additional docs: ${getDocsPath()}
- Examples: ${getExamplesPath()} (extensions, custom tools, SDK)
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

export type SkillFileReadTool = "read" | "bash" | "indirect";

export function selectSkillFileReadTool(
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

export function normalizePromptSnippet(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const oneLine = text
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return oneLine.length > 0 ? oneLine : undefined;
}

export function normalizePromptGuidelines(guidelines: readonly string[] | undefined): string[] {
  if (!guidelines || guidelines.length === 0) return [];
  const unique = new Set<string>();
  for (const guideline of guidelines) {
    const normalized = guideline.trim();
    if (normalized.length > 0) unique.add(normalized);
  }
  return [...unique];
}
