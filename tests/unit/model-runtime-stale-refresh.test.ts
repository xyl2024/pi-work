import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { getModelWithModelsRefresh } from "@/lib/server/llm-audit";

const originalLogFile = process.env.PI_WORK_LOG_FILE;
process.env.PI_WORK_LOG_FILE = "off";

type GlobalWithRuntime = typeof globalThis & { __piLlmAuditModelRuntime?: unknown };

function fakeRuntime(knownModels: string[]) {
  const getModel = vi.fn((provider: string, modelId: string) =>
    knownModels.includes(`${provider}/${modelId}`) ? { id: modelId, provider } : undefined,
  );
  const refresh = vi.fn(async () => {
    knownModels.push("late/glm-5.3");
    return { aborted: false, errors: new Map() };
  });
  return { getModel, refresh, runtime: { getModel, refresh } as unknown as ModelRuntime };
}

beforeEach(() => {
  delete (globalThis as GlobalWithRuntime).__piLlmAuditModelRuntime;
});

describe("getModelWithModelsRefresh", () => {
  it("returns the model without refreshing when the runtime already knows it", async () => {
    const { runtime, getModel, refresh } = fakeRuntime(["ready/glm-5.3"]);
    const model = await getModelWithModelsRefresh(runtime, "ready", "glm-5.3");
    expect(model).toEqual({ id: "glm-5.3", provider: "ready" });
    expect(getModel).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refreshes the shared runtime once and finds a model added to models.json after startup", async () => {
    const { runtime, getModel, refresh } = fakeRuntime([]);
    (globalThis as GlobalWithRuntime).__piLlmAuditModelRuntime = runtime;
    const model = await getModelWithModelsRefresh(runtime, "late", "glm-5.3");
    expect(model).toEqual({ id: "glm-5.3", provider: "late" });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(getModel).toHaveBeenCalledTimes(2);
  });

  it("returns undefined without throwing when the model is still missing after a refresh", async () => {
    const { runtime, refresh } = fakeRuntime([]);
    (globalThis as GlobalWithRuntime).__piLlmAuditModelRuntime = runtime;
    const model = await getModelWithModelsRefresh(runtime, "absent", "glm-5.3");
    expect(model).toBeUndefined();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

afterAll(() => {
  if (originalLogFile === undefined) delete process.env.PI_WORK_LOG_FILE;
  else process.env.PI_WORK_LOG_FILE = originalLogFile;
});
