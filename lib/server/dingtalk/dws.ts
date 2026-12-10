import { execFile } from "node:child_process";
import { sanitizeChildEnv } from "@/lib/server/env-sanitize";
import type { DingTalkDwsOutput } from "@/lib/shared/dingtalk-auth";

export const DWS_BINARY = "dws";
export const DWS_TIMEOUT_MS = 15_000;
const DWS_MAX_BUFFER_BYTES = 4 * 1024 * 1024;

export interface DingTalkDwsRunOptions {
  timeoutMs?: number;
  input?: string;
}

export interface DingTalkDwsRunner {
  run(argv: readonly string[], options?: DingTalkDwsRunOptions): Promise<DingTalkDwsOutput>;
}

export function createDingTalkDwsRunner(binary: string = DWS_BINARY): DingTalkDwsRunner {
  return {
    run(argv, options = {}) {
      return new Promise((resolve) => {
        const child = execFile(
          binary,
          [...argv],
          {
            env: sanitizeChildEnv(),
            timeout: options.timeoutMs ?? DWS_TIMEOUT_MS,
            maxBuffer: DWS_MAX_BUFFER_BYTES,
            windowsHide: true,
            encoding: "utf8",
          },
          (error, stdout, stderr) => {
            if (!error) {
              resolve({ exitCode: 0, stdout, stderr, notFound: false });
              return;
            }
            const code = (error as { code?: number | string }).code;
            resolve({
              exitCode: typeof code === "number" ? code : null,
              stdout: stdout ?? "",
              stderr: stderr ?? "",
              notFound: code === "ENOENT",
            });
          },
        );
        child.stdin?.end(options.input ?? "");
      });
    },
  };
}

export const defaultDingTalkDwsRunner: DingTalkDwsRunner = createDingTalkDwsRunner();
