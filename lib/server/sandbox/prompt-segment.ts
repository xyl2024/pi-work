import type { ResolvedSandboxPolicy } from "./policy";

export function composeAppendSandboxSegment(policy: ResolvedSandboxPolicy): string {
  const { writableRoots } = policy;
  if (writableRoots.kind === "none") {
    return "Sandbox mode: read-only. You can read files but cannot write, modify or delete anything.";
  }
  if (writableRoots.kind === "anywhere") {
    return "Sandbox mode: full-access. You can write to any directory.";
  }
  return [
    "Sandbox mode: workspace-write. You can write files only inside these directories; every other path is read-only:",
    ...writableRoots.roots.map((root) => `- ${root}`),
  ].join("\n");
}

export class LiveAppendSystemPrompt {
  private baseAppend: string[] = [];

  constructor(
    private readonly sandboxPolicy: () => ResolvedSandboxPolicy,
    private readonly compose: (baseAppend: string[], sandboxBlock: string) => string[],
  ) {}

  withBaseAppend(baseAppend: string[]): string[] {
    this.baseAppend = baseAppend;
    return this.render();
  }

  render(): string[] {
    return this.compose(this.baseAppend, composeAppendSandboxSegment(this.sandboxPolicy()));
  }
}
