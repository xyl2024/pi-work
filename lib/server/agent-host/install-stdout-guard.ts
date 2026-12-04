import { installStdoutGuard } from "./stdout-guard";

export const hostProtocolOut = installStdoutGuard({
  stdout: process.stdout,
  stderr: process.stderr,
});
