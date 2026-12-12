import { afterAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { api } from "./helpers";

const AGENT_DIR = process.env.PI_CODING_AGENT_DIR ?? join(process.env.HOME ?? "", ".pi-dev/agent");
const MODELS_JSON = join(AGENT_DIR, "models.json");
const SOURCE_PROVIDER = "deepseek";
const KEEP_MODEL = "deepseek-flash";

let modelsBackup: string | null = null;
let authBackup: string | null = null;

function restore(path: string, backup: string): void {
  if (backup === "") rmSync(path, { force: true });
  else writeFileSync(path, backup, "utf8");
}

function readBackup(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

afterAll(() => {
  if (modelsBackup !== null) restore(MODELS_JSON, modelsBackup);
  if (authBackup !== null) restore(join(AGENT_DIR, "auth.json"), authBackup);
});

interface CatalogBody {
  catalog?: { providers?: { id: string; models: { id: string }[] }[] };
  modelList?: { id: string; provider: string }[];
}

async function fetchCatalog(): Promise<CatalogBody> {
  const { status, body } = await api("/api/models");
  expect(status).toBe(200);
  return body as unknown as CatalogBody;
}

describe("provider conversion to custom models", () => {
  it("converts a subset of models into an independent provider, so deleted models stop being selectable", async () => {
    modelsBackup = readBackup(MODELS_JSON);
    authBackup = readBackup(join(AGENT_DIR, "auth.json"));
    const keyResponse = await api(`/api/auth/api-key/${SOURCE_PROVIDER}`, {
      method: "POST",
      body: JSON.stringify({ apiKey: "sk-test-not-real" }),
    });
    expect(keyResponse.status).toBe(200);

    const { status, body } = await api("/api/models-config/convert", {
      method: "POST",
      body: JSON.stringify({ providerId: SOURCE_PROVIDER, modelIds: [KEEP_MODEL] }),
    });
    expect(status).toBe(200);
    const name = body.name;
    expect(typeof name).toBe("string");
    expect(name).not.toBe(SOURCE_PROVIDER);

    const catalog = await fetchCatalog();
    const converted = catalog.catalog?.providers?.find((provider) => provider.id === name);
    expect(converted?.models.map((model) => model.id)).toEqual([KEEP_MODEL]);

    const available = catalog.modelList?.filter((model) => model.provider === name) ?? [];
    expect(available.map((model) => model.id)).toEqual([KEEP_MODEL]);
  });

  it("rejects an empty model selection", async () => {
    const { status } = await api("/api/models-config/convert", {
      method: "POST",
      body: JSON.stringify({ providerId: SOURCE_PROVIDER, modelIds: [] }),
    });
    expect(status).toBe(400);
  });
});
