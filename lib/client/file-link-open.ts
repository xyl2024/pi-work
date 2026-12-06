import type { FileLinkTarget } from "@/lib/shared/file-link";

export type FileLinkOpenResult = "opened" | "revealed";

export interface FileLinkOpeners {
  isDirectory: (path: string) => Promise<boolean>;
  openFile: (filePath: string, fileName: string, line?: number) => void;
  revealInExplorer?: (path: string) => void;
}

export async function openFileLinkTarget(
  target: FileLinkTarget,
  openers: FileLinkOpeners,
): Promise<FileLinkOpenResult> {
  const isDirectory = await openers.isDirectory(target.path).catch(() => false);

  if (isDirectory && openers.revealInExplorer) {
    openers.revealInExplorer(target.path);
    return "revealed";
  }

  openers.openFile(target.path, target.name, target.line);
  return "opened";
}
