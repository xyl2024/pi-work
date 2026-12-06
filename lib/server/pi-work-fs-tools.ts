import {
  createEditToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import {
  createSandboxedEditOperations,
  createSandboxedReadOperations,
  createSandboxedWriteOperations,
  fsSandboxEnforcement,
  isSandboxDeniedError,
} from "./sandbox/fs";
import { applySandboxReport, sandboxDenialReport, sandboxParameterErrorResult, sandboxRefusalResult, withSandboxNotice } from "./sandbox/outcome";
import { resolveSandboxPolicy, type ResolvedSandboxPolicy } from "./sandbox/policy";
import {
  SANDBOX_ESCALATION_TOOL_NOTE,
  escalationDenialReport,
  resolveCallSandbox,
  sessionSwitchNotice,
  withEscalationParameters,
  type EscalationAsker,
} from "./sandbox/escalation";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FsToolDefinition = ToolDefinition<any, any, any>;

type PolicyReader = () => ResolvedSandboxPolicy;

export interface FsToolOptions {
  escalation?: EscalationAsker | null;
}

function pathOf(params: unknown): string {
  const path = (params as { path?: unknown } | null)?.path;
  return typeof path === "string" ? path : "";
}

function fenced(
  cwd: string,
  policy: PolicyReader,
  options: FsToolOptions,
  build: (reader: PolicyReader) => FsToolDefinition,
): FsToolDefinition {
  const blueprint = build(policy);
  const escalating = Boolean(options.escalation);
  return {
    ...blueprint,
    parameters: escalating ? withEscalationParameters(blueprint.parameters) : blueprint.parameters,
    description: escalating ? `${blueprint.description}${SANDBOX_ESCALATION_TOOL_NOTE}` : blueprint.description,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const base = policy();
      const call = await resolveCallSandbox({
        params,
        toolCallId,
        subject: pathOf(params),
        baseMode: base.mode,
        signal,
        ask: options.escalation ?? null,
      });
      if (call.kind === "invalid") {
        return sandboxParameterErrorResult(call.text);
      }
      if (call.kind === "refused") {
        return sandboxRefusalResult(escalationDenialReport(call.mode, call.text));
      }
      const widenedMode = call.kind === "widened" ? call.mode : null;
      const effective = (): ResolvedSandboxPolicy =>
        widenedMode === null ? base : resolveSandboxPolicy({ mode: widenedMode, approval: base.approval }, cwd);
      const tool = build(() => effective());
      try {
        const result = await tool.execute(toolCallId, params, signal, onUpdate, ctx);
        return withSandboxNotice(
          applySandboxReport(result, {
            mode: effective().mode,
            denied: false,
            enforcement: fsSandboxEnforcement(effective()),
            failure: null,
            note: null,
          }),
          sessionSwitchNotice(call),
        );
      } catch (error) {
        if (!isSandboxDeniedError(error)) throw error;
        return applySandboxReport(
          { content: [], details: undefined, isError: true },
          sandboxDenialReport({
            mode: effective().mode,
            enforcement: fsSandboxEnforcement(effective()),
            detail: `Path: ${error.path}`,
          }),
        );
      }
    },
  };
}

export function createPiWorkReadTool(cwd: string, policy: PolicyReader): FsToolDefinition {
  return fenced(cwd, policy, {}, () =>
    createReadToolDefinition(cwd, { operations: createSandboxedReadOperations() }),
  );
}

export function createPiWorkEditTool(
  cwd: string,
  policy: PolicyReader,
  options: FsToolOptions = {},
): FsToolDefinition {
  return fenced(cwd, policy, options, (reader) =>
    createEditToolDefinition(cwd, { operations: createSandboxedEditOperations(reader) }),
  );
}

export function createPiWorkWriteTool(
  cwd: string,
  policy: PolicyReader,
  options: FsToolOptions = {},
): FsToolDefinition {
  return fenced(cwd, policy, options, (reader) =>
    createWriteToolDefinition(cwd, { operations: createSandboxedWriteOperations(reader) }),
  );
}
