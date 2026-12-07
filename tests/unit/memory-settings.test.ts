import { describe, expect, it } from "vitest";
import { readConfig } from "@/lib/server/config";
import { GET as getSettings, PUT as putSettings } from "@/app/api/settings/route";
import { POST as postDreamRun } from "@/app/api/memory/dreams/run/route";
import {
  memoryDreamScheduler,
  nextMemoryDreamStart,
} from "@/lib/server/memory-dream-schedule-runtime";
import { createSandbox } from "./sandbox";

function sandbox(): void {
  createSandbox("pi-work-memory-settings-");
}

function put(body: unknown): Promise<Response> {
  return putSettings(
    new Request("http://localhost:30143/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

const OFF = { enabled: false, rhythm: "manual", cron: "0 4 * * 0" };

describe("memory settings", () => {
  it("reports memory off by default", async () => {
    sandbox();

    const body = await (await getSettings()).json();

    expect(body.memory).toEqual(OFF);
  });

  it("flips the global switch through the settings route", async () => {
    sandbox();

    const response = await put({ memory: { enabled: true } });
    expect(response.status).toBe(200);

    expect(readConfig().memory).toEqual({ ...OFF, enabled: true });
    expect((await (await getSettings()).json()).memory).toEqual({ ...OFF, enabled: true });
  });

  it("saves a scheduled rhythm with its cron expression", async () => {
    sandbox();

    const response = await put({ memory: { enabled: true, rhythm: "scheduled", cron: "0 9 * * 1" } });
    expect(response.status).toBe(200);

    expect(readConfig().memory).toEqual({ enabled: true, rhythm: "scheduled", cron: "0 9 * * 1" });
  });

  it("rejects a rhythm outside the three states without writing", async () => {
    sandbox();

    const response = await put({ memory: { enabled: true, rhythm: "weekly" } });

    expect(response.status).toBe(400);
    expect(readConfig().memory).toEqual(OFF);
  });

  it("rejects an unparseable cron when the rhythm is scheduled", async () => {
    sandbox();

    const response = await put({ memory: { enabled: true, rhythm: "scheduled", cron: "every other tuesday" } });

    expect(response.status).toBe(400);
    expect(readConfig().memory).toEqual(OFF);
  });

  it("rejects a non-boolean enabled flag without writing", async () => {
    sandbox();

    const response = await put({ memory: { enabled: "yes" } });

    expect(response.status).toBe(400);
    expect(readConfig().memory).toEqual(OFF);
  });

  it("rejects a non-object memory value", async () => {
    sandbox();

    const response = await put({ memory: true });

    expect(response.status).toBe(400);
    expect(readConfig().memory).toEqual(OFF);
  });

  it("arms the schedule as soon as a scheduled rhythm is saved", async () => {
    sandbox();
    expect(nextMemoryDreamStart()).toBeNull();

    await put({ memory: { enabled: true, rhythm: "scheduled", cron: "0 4 * * 0" } });

    expect(memoryDreamScheduler().nextRunAt()).toBe(nextMemoryDreamStart()?.getTime());
  });

  it("drops the armed schedule when memory or the rhythm turns off", async () => {
    sandbox();
    await put({ memory: { enabled: true, rhythm: "scheduled", cron: "0 4 * * 0" } });
    expect(memoryDreamScheduler().nextRunAt()).not.toBeNull();

    await put({ memory: { enabled: true, rhythm: "manual" } });
    expect(memoryDreamScheduler().nextRunAt()).toBeNull();

    await put({ memory: { enabled: true, rhythm: "scheduled", cron: "0 4 * * 0" } });
    await put({ memory: { enabled: false, rhythm: "scheduled", cron: "0 4 * * 0" } });
    expect(memoryDreamScheduler().nextRunAt()).toBeNull();
  });

  it("keeps the stored cron when only the rhythm is patched", async () => {
    sandbox();
    await put({ memory: { enabled: true, rhythm: "scheduled", cron: "0 9 * * 1" } });

    await put({ memory: { rhythm: "manual" } });

    expect(readConfig().memory).toEqual({ enabled: true, rhythm: "manual", cron: "0 9 * * 1" });
  });

  it("refuses a manual dream while the rhythm is off", async () => {
    sandbox();
    await put({ memory: { enabled: true, rhythm: "off" } });

    expect((await postDreamRun()).status).toBe(404);
  });

  it("keeps other config keys when the switch flips", async () => {
    sandbox();
    await put({ load_pi_docs: false });

    await put({ memory: { enabled: true } });

    expect(readConfig().load_pi_docs).toBe(false);
    expect(readConfig().memory).toEqual({ ...OFF, enabled: true });
  });
});
