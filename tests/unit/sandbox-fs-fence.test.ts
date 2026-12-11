import { afterEach, describe, expect, it } from "vitest";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sandboxDenialMarker } from "@/lib/shared/sandbox-denial";
import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";
import {
  FS_SANDBOX_DENIED,
  createSandboxedEditOperations,
  createSandboxedReadOperations,
  createSandboxedWriteOperations,
  isSandboxDeniedError,
} from "@/lib/server/sandbox/fs";
import type { ResolvedSandboxPolicy } from "@/lib/server/sandbox/policy";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { createPiWorkReadTool, createPiWorkWriteTool } from "@/lib/server/pi-work-fs-tools";

const created: string[] = [];

function tempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  created.push(dir);
  return dir;
}

function within(roots: string[]): ResolvedSandboxPolicy {
  return { mode: "workspace-write", approval: "ask", writableRoots: { kind: "within", roots }, readOnlyRoots: [] };
}

function readOnly(): ResolvedSandboxPolicy {
  return { mode: "read-only", approval: "ask", writableRoots: { kind: "none" }, readOnlyRoots: [] };
}

function fullAccess(): ResolvedSandboxPolicy {
  return { mode: "full-access", approval: "never", writableRoots: { kind: "anywhere" }, readOnlyRoots: [] };
}

function toolContext(cwd: string): ExtensionToolContext {
  return { cwd } as unknown as ExtensionToolContext;
}

function textOf(result: { content: readonly { type: string; text?: string }[] }): string {
  return result.content.map((part) => part.text ?? "").join("\n");
}

function sandboxOf(result: { structuredContent?: unknown }): Record<string, unknown> | undefined {
  return (result.structuredContent as { sandbox?: Record<string, unknown> } | undefined)?.sandbox;
}

async function denialOf(run: () => Promise<unknown>): Promise<unknown> {
  return run().then(
    () => null,
    (error: unknown) => error,
  );
}

afterEach(() => {
  while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
});

describe("fenced writes", () => {
  it("writes a file inside the writable root", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const operations = createSandboxedWriteOperations(() => within([root]));
    const target = join(root, "notes.md");

    await operations.mkdir(join(root, "nested"));
    await operations.writeFile(target, "hello");

    expect(readFileSync(target, "utf-8")).toBe("hello");
  });

  it("denies a write outside the writable root and creates nothing", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const outside = tempDir("pi-work-fs-fence-outside-");
    const target = join(outside, "escaped.md");
    const operations = createSandboxedWriteOperations(() => within([root]));

    const error = await denialOf(() => operations.writeFile(target, "nope"));

    expect(error).toMatchObject({ code: FS_SANDBOX_DENIED });
    expect((error as Error).message).toContain(sandboxDenialMarker("workspace-write"));
    expect(existsSync(target)).toBe(false);
  });

  it("denies creating a directory outside the writable root", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const outside = join(tempDir("pi-work-fs-fence-outside-"), "made-up");
    const operations = createSandboxedWriteOperations(() => within([root]));

    const error = await denialOf(() => operations.mkdir(outside));

    expect(error).toMatchObject({ code: FS_SANDBOX_DENIED });
    expect(existsSync(outside)).toBe(false);
  });

  it("does not let a sibling directory pass for the root by sharing a name prefix", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const sibling = `${root}-sibling`;
    mkdirSync(sibling);
    created.push(sibling);
    const operations = createSandboxedWriteOperations(() => within([root]));

    const error = await denialOf(() => operations.writeFile(join(sibling, "note.md"), "nope"));

    expect(error).toMatchObject({ code: FS_SANDBOX_DENIED });
    expect(existsSync(join(sibling, "note.md"))).toBe(false);
  });

  it("follows a symbolic link inside the root and denies the write when it points outside", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const outside = tempDir("pi-work-fs-fence-outside-");
    const link = join(root, "escape");
    symlinkSync(outside, link);
    const operations = createSandboxedWriteOperations(() => within([root]));

    const error = await denialOf(() => operations.writeFile(join(link, "escaped.md"), "nope"));

    expect(error).toMatchObject({ code: FS_SANDBOX_DENIED });
    expect(existsSync(join(outside, "escaped.md"))).toBe(false);
  });

  it("denies writing through a dangling symbolic link that points outside", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const outside = tempDir("pi-work-fs-fence-outside-");
    const link = join(root, "dangling.md");
    symlinkSync(join(outside, "created-through-link.md"), link);
    const operations = createSandboxedWriteOperations(() => within([root]));

    const error = await denialOf(() => operations.writeFile(link, "nope"));

    expect(error).toMatchObject({ code: FS_SANDBOX_DENIED });
    expect(existsSync(join(outside, "created-through-link.md"))).toBe(false);
  });

  it("lets the system temp directory be written in workspace mode", async () => {
    const cwd = tempDir("pi-work-fs-fence-cwd-");
    const scratch = tempDir("pi-work-fs-fence-scratch-");
    const policy = resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, cwd);
    const operations = createSandboxedWriteOperations(() => policy);
    const target = join(scratch, "scratch.md");

    await operations.writeFile(target, "scratch");

    expect(readFileSync(target, "utf-8")).toBe("scratch");
  });

  it("denies every write in read-only mode", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const operations = createSandboxedWriteOperations(readOnly);
    const target = join(root, "note.md");

    const error = await denialOf(() => operations.writeFile(target, "nope"));

    expect(error).toMatchObject({ code: FS_SANDBOX_DENIED });
    expect(existsSync(target)).toBe(false);
  });

  it("lets full access write outside any root", async () => {
    const outside = tempDir("pi-work-fs-fence-outside-");
    const operations = createSandboxedWriteOperations(fullAccess);
    const target = join(outside, "free.md");

    await operations.writeFile(target, "free");

    expect(readFileSync(target, "utf-8")).toBe("free");
  });

  it("refuses the write when the fence cannot resolve the path", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const hidden = join(root, "hidden");
    mkdirSync(hidden);
    chmodSync(hidden, 0o000);
    const operations = createSandboxedWriteOperations(() => within([root]));

    const error = await denialOf(() => operations.writeFile(join(hidden, "note.md"), "nope"));

    chmodSync(hidden, 0o700);
    expect(error).toMatchObject({ code: FS_SANDBOX_DENIED });
    expect(existsSync(join(hidden, "note.md"))).toBe(false);
  });

  it("refuses a write through a symbolic link loop instead of judging the unresolved path", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    symlinkSync(join(root, "b"), join(root, "a"));
    symlinkSync(join(root, "a"), join(root, "b"));
    const operations = createSandboxedWriteOperations(() => within([root]));

    const error = await denialOf(() => operations.writeFile(join(root, "a"), "nope"));

    expect(error).toMatchObject({ code: FS_SANDBOX_DENIED });
  });

  it("keeps a system permission error apart from a policy denial", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const locked = join(root, "locked");
    mkdirSync(locked, { mode: 0o500 });
    const operations = createSandboxedWriteOperations(() => within([root]));

    const error = (await denialOf(() =>
      operations.writeFile(join(locked, "note.md"), "nope"),
    )) as NodeJS.ErrnoException;

    expect((error as { code?: unknown }).code).toBe("EACCES");
    expect(isSandboxDeniedError(error)).toBe(false);
    chmodSync(locked, 0o700);
  });
});

describe("fenced edits", () => {
  it("edits a file inside the writable root", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const target = join(root, "note.md");
    writeFileSync(target, "before");
    const operations = createSandboxedEditOperations(() => within([root]));

    await operations.access(target);
    const before = await operations.readFile(target);
    await operations.writeFile(target, `${before.toString("utf-8")} after`);

    expect(readFileSync(target, "utf-8")).toBe("before after");
  });

  it("denies an edit that lands outside the writable root", async () => {
    const root = tempDir("pi-work-fs-fence-root-");
    const outside = tempDir("pi-work-fs-fence-outside-");
    const target = join(outside, "note.md");
    writeFileSync(target, "before");
    const operations = createSandboxedEditOperations(() => within([root]));

    const error = await denialOf(() => operations.writeFile(target, "after"));

    expect(error).toMatchObject({ code: FS_SANDBOX_DENIED });
    expect(readFileSync(target, "utf-8")).toBe("before");
  });
});

describe("fenced fs tools", () => {
  it("writes inside the session directory through the write tool", async () => {
    const cwd = tempDir("pi-work-fs-tools-cwd-");
    const tool = createPiWorkWriteTool(cwd, () => within([cwd]));

    const result = await tool.execute(
      "call-1",
      { path: "note.md", content: "hello" },
      undefined,
      undefined,
      toolContext(cwd),
    );

    expect(readFileSync(join(cwd, "note.md"), "utf-8")).toBe("hello");
    expect(sandboxOf(result)).toEqual({
      mode: "workspace-write",
      denied: false,
      enforcement: "full",
      failure: null,
    });
  });

  it("rejects an absolute path outside the session directory through the write tool", async () => {
    const cwd = tempDir("pi-work-fs-tools-cwd-");
    const outside = tempDir("pi-work-fs-fence-outside-");
    const target = join(outside, "escaped.md");
    const tool = createPiWorkWriteTool(cwd, () => within([cwd]));

    const result = await tool.execute(
      "call-1",
      { path: target, content: "nope" },
      undefined,
      undefined,
      toolContext(cwd),
    );

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(sandboxDenialMarker("workspace-write"));
    expect(sandboxOf(result)).toEqual({
      mode: "workspace-write",
      denied: true,
      enforcement: "full",
      failure: null,
    });
    expect(existsSync(target)).toBe(false);
  });

  it("reads outside the session directory through the read tool", async () => {
    const cwd = tempDir("pi-work-fs-tools-cwd-");
    const outside = tempDir("pi-work-fs-fence-outside-");
    const target = join(outside, "readable.md");
    writeFileSync(target, "read me");
    const tool = createPiWorkReadTool(cwd, () => within([cwd]));

    const result = await tool.execute("call-1", { path: target }, undefined, undefined, toolContext(cwd));

    expect(result.content).toEqual([{ type: "text", text: "read me" }]);
    expect(sandboxOf(result)).toEqual({
      mode: "workspace-write",
      denied: false,
      enforcement: "full",
      failure: null,
    });
  });
});

describe("unfenced reads", () => {
  it("reads a path outside every writable root", async () => {
    const outside = tempDir("pi-work-fs-fence-outside-");
    const target = join(outside, "readable.md");
    writeFileSync(target, "read me");
    const operations = createSandboxedReadOperations();

    await operations.access(target);

    expect((await operations.readFile(target)).toString("utf-8")).toBe("read me");
  });

  it("reads outside the writable root in read-only mode", async () => {
    const outside = tempDir("pi-work-fs-fence-outside-");
    const target = join(outside, "readable.md");
    writeFileSync(target, "read me");
    const operations = createSandboxedReadOperations();

    expect((await operations.readFile(target)).toString("utf-8")).toBe("read me");
    expect(operations.createReadStream).toBeTypeOf("function");
  });
});
