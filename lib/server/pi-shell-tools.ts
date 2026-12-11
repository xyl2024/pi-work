import {
  createBashToolDefinition,
  createPowerShellToolDefinition,
  truncateHead,
  type AgentToolResult,
  type BashOperations,
  type BashSpawnContext,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { sanitizeChildEnv } from "@/lib/server/env-sanitize";
import {
  COMMAND_SYNC_WAIT_SECONDS,
  HANDOVER_EXIT_CODE,
  createBackgroundShellBashOperations,
  createBackgroundShellPowerShellOperations,
  type BackgroundShellJob,
} from "@/lib/server/background-shell-jobs";
import { WAIT_COMMAND_TOOL_NAME } from "@/lib/shared/wait-command-tool-types";
import type { SandboxMode, SandboxPolicy } from "@/lib/shared/sandbox-policy";
import type { SandboxBackends } from "@/lib/server/sandbox/backend";
import {
  applySandboxReport,
  sandboxParameterErrorResult,
  sandboxRefusalResult,
  withSandboxNotice,
  type SandboxCallReport,
} from "@/lib/server/sandbox/outcome";
import {
  SANDBOX_ESCALATION_PARAMETERS,
  SANDBOX_ESCALATION_TOOL_NOTE,
  escalationDenialReport,
  resolveCallSandbox,
  sessionSwitchNotice,
  withCallMode,
  type EscalationAsker,
} from "@/lib/server/sandbox/escalation";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShellToolDefinition = ToolDefinition<any, any, any>;

type ShellToolResult = AgentToolResult<unknown>;

function privateEnv(context: BashSpawnContext): BashSpawnContext {
  return { ...context, env: sanitizeChildEnv(context.env) };
}

const SHELL_PARAMETERS = Type.Object({
  ...SANDBOX_ESCALATION_PARAMETERS,
  command: Type.String({ description: "Shell command to execute" }),
  timeout: Type.Optional(
    Type.Number({
      description: `Maximum seconds to wait for the command before handing it off to a background job (default ${COMMAND_SYNC_WAIT_SECONDS}). It is the synchronous wait budget, not the command's lifetime: when it elapses the command keeps running in the background and ${WAIT_COMMAND_TOOL_NAME} collects it.`,
    }),
  ),
  description: Type.String({
    description:
      "Clear, concise description of what the command does in active voice, 5-10 words, in the language the user is writing in",
  }),
});

const SHELL_DESCRIPTION_SUFFIX = ` A \`timeout\` caps how long this call waits synchronously; when it elapses the command is not killed — it keeps running as a background job that \`${WAIT_COMMAND_TOOL_NAME}\` reads.${SANDBOX_ESCALATION_TOOL_NOTE}`;

const SHELL_PROMPT_GUIDELINES = [
  `Long-running commands: pass \`timeout\` as the synchronous wait budget. Hitting it hands the command off to a background job instead of failing; call \`${WAIT_COMMAND_TOOL_NAME}\` with the reported job id to read new output and get the exit code instead of rerunning the command.`,
];

type ShellOperationsFactory = (input: {
  sessionId: string | null;
  mode: SandboxMode | null;
  onHandover: (job: BackgroundShellJob) => void;
  onSandbox: (report: SandboxCallReport) => void;
}) => BashOperations;

type ShellDefinitionBuilder = (operations?: BashOperations) => ShellToolDefinition;

export interface ShellToolOptions {
  sandboxPolicy?: () => SandboxPolicy | null;
  sandboxBackends?: SandboxBackends;
  escalation?: EscalationAsker | null;
}

function withHandover(
  builder: ShellDefinitionBuilder,
  createOperations: ShellOperationsFactory,
  options: ShellToolOptions,
): ShellToolDefinition {
  const blueprint = builder();
  return {
    ...blueprint,
    parameters: SHELL_PARAMETERS,
    description: `${blueprint.description}${SHELL_DESCRIPTION_SUFFIX}`,
    promptGuidelines: [...(blueprint.promptGuidelines ?? []), ...SHELL_PROMPT_GUIDELINES],
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const call = await resolveCallSandbox({
        params,
        toolCallId,
        subject: commandOf(params),
        baseMode: (options.sandboxPolicy?.() ?? null)?.mode ?? null,
        signal,
        ask: options.escalation ?? null,
      });
      if (call.kind === "invalid") {
        return sandboxParameterErrorResult(call.text);
      }
      if (call.kind === "refused") {
        return sandboxRefusalResult(escalationDenialReport(call.mode, call.text));
      }
      let handedOff: BackgroundShellJob | null = null;
      let sandbox: SandboxCallReport | null = null;
      const definition = builder(
        createOperations({
          sessionId: ctx?.sessionManager.getSessionId() ?? null,
          mode: call.kind === "widened" ? call.mode : null,
          onHandover: (job) => {
            handedOff = job;
          },
          onSandbox: (report) => {
            sandbox = report;
          },
        }),
      );
      const result = (await definition.execute(toolCallId, params, signal, onUpdate, ctx)) as ShellToolResult;
      const timeoutSeconds = (params as { timeout?: number }).timeout;
      const described = handedOff ? describeHandover(result, handedOff, timeoutSeconds) : result;
      return withSandboxNotice(applySandboxReport(described, sandbox), sessionSwitchNotice(call));
    },
  };
}

function commandOf(params: unknown): string {
  const command = (params as { command?: unknown } | null)?.command;
  return typeof command === "string" ? command : "";
}

interface HandedOffShellOutput {
  exit_code?: number;
  output?: string;
  truncated?: boolean;
}

function handedOffOutputOf(result: ShellToolResult): HandedOffShellOutput | null {
  const structured = result.structuredContent;
  if (!structured || typeof structured !== "object") return null;
  const output = structured as HandedOffShellOutput;
  return output.exit_code === HANDOVER_EXIT_CODE ? output : null;
}

function describeHandover(
  result: ShellToolResult,
  job: BackgroundShellJob,
  timeoutSeconds: number | undefined,
): ShellToolResult {
  const handed = handedOffOutputOf(result);
  if (!handed) return result;
  const captured = truncateHead((handed.output ?? "").replace(/\s+$/, ""));
  const truncated =
    handed.truncated || captured.truncated ? `\n\n(Output truncated. Full output: ${job.outputFile})` : "";
  const seconds = typeof timeoutSeconds === "number" ? timeoutSeconds : COMMAND_SYNC_WAIT_SECONDS;
  const note = `Command still running after ${seconds} seconds of synchronous waiting; handed off to background job ${job.id}. Use ${WAIT_COMMAND_TOOL_NAME} with job_id "${job.id}" to read new output and get the exit code.`;
  return {
    ...result,
    isError: false,
    content: [{ type: "text", text: captured.content ? `${captured.content}${truncated}\n\n${note}` : note }],
  };
}

export function createPiWorkBashTool(cwd: string, options: ShellToolOptions = {}): ShellToolDefinition {
  return withHandover(
    (operations) => createBashToolDefinition(cwd, { spawnHook: privateEnv, operations }),
    ({ sessionId, mode, onHandover, onSandbox }) =>
      createBackgroundShellBashOperations({
        sessionId,
        onHandover,
        onSandbox,
        ...shellSandbox(options, mode),
      }),
    options,
  );
}

export function createPiWorkPowerShellTool(cwd: string, options: ShellToolOptions = {}): ShellToolDefinition {
  return withHandover(
    (operations) => createPowerShellToolDefinition(cwd, { spawnHook: privateEnv, operations }),
    ({ sessionId, mode, onHandover, onSandbox }) =>
      createBackgroundShellPowerShellOperations({
        sessionId,
        onHandover,
        onSandbox,
        ...shellSandbox(options, mode),
      }),
    options,
  );
}

function shellSandbox(options: ShellToolOptions, mode: SandboxMode | null) {
  const policy = options.sandboxPolicy;
  return {
    ...(policy ? { sandbox: () => withCallMode(policy(), mode) } : {}),
    ...(options.sandboxBackends ? { sandboxBackends: options.sandboxBackends } : {}),
  };
}
