import { execFile, spawn } from "node:child_process";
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

export interface DingTalkDwsStreamOptions {
  onStderr?: (chunk: string) => void;
}

export interface DingTalkDwsExit {
  exitCode: number | null;
  notFound: boolean;
}

export interface DingTalkDwsStream {
  exited: Promise<DingTalkDwsExit>;
  cancel(): void;
}

export interface DingTalkDwsStreamer {
  stream(argv: readonly string[], options?: DingTalkDwsStreamOptions): DingTalkDwsStream;
}

export interface DingTalkDwsGateway extends DingTalkDwsRunner, DingTalkDwsStreamer {}

export function createDingTalkDwsRunner(binary: string = DWS_BINARY): DingTalkDwsGateway {
  return {
    stream(argv, options = {}) {
      const child = spawn(binary, [...argv], {
        env: sanitizeChildEnv(),
        stdio: ["ignore", "ignore", "pipe"],
        windowsHide: true,
      });
      const exited = new Promise<DingTalkDwsExit>((resolve) => {
        let settled = false;
        const settle = (exit: DingTalkDwsExit): void => {
          if (settled) return;
          settled = true;
          resolve(exit);
        };
        child.stderr?.setEncoding("utf8");
        child.stderr?.on("data", (chunk: string) => options.onStderr?.(chunk));
        child.on("error", (error: NodeJS.ErrnoException) =>
          settle({ exitCode: null, notFound: error.code === "ENOENT" }),
        );
        child.on("close", (code) => settle({ exitCode: code, notFound: false }));
      });
      return {
        exited,
        cancel() {
          child.kill("SIGTERM");
        },
      };
    },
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

export const defaultDingTalkDwsRunner: DingTalkDwsGateway = createDingTalkDwsRunner();
