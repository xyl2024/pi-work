import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as RecipientsModule from "@/lib/server/channels/recipients";

let dir: string;
let mod: typeof RecipientsModule;

function resetDb(): void {
  const handle = (globalThis as { __piChannelsDb?: { close: () => void } }).__piChannelsDb;
  handle?.close();
  delete (globalThis as { __piChannelsDb?: unknown }).__piChannelsDb;
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "pi-work-channel-recipients-"));
  process.env.PI_WORK_CHANNELS_DB = join(dir, "channels.db");
  resetDb();
  mod = await import("@/lib/server/channels/recipients");
});

afterEach(() => {
  resetDb();
  delete process.env.PI_WORK_CHANNELS_DB;
  rmSync(dir, { recursive: true, force: true });
});

describe("channel recipients", () => {
  it("keeps a user the channel has seen, so a later send has someone to address", () => {
    mod.rememberRecipient("channel-1", "alice@im.wechat");
    expect(mod.listRecipients("channel-1").map((r) => r.userId)).toEqual(["alice@im.wechat"]);
  });

  it("remembers each user once and moves them to the front on the next message", () => {
    mod.rememberRecipient("channel-1", "alice@im.wechat");
    mod.rememberRecipient("channel-1", "bob@im.wechat");
    const [first] = mod.listRecipients("channel-1");
    expect(first.userId).toBe("bob@im.wechat");
    mod.rememberRecipient("channel-1", "alice@im.wechat");
    expect(mod.listRecipients("channel-1").map((r) => r.userId)).toEqual(["alice@im.wechat", "bob@im.wechat"]);
    expect(mod.listRecipients("channel-1")).toHaveLength(2);
  });

  it("scopes recipients to their own channel", () => {
    mod.rememberRecipient("channel-1", "alice@im.wechat");
    mod.rememberRecipient("channel-2", "bob@im.wechat");
    expect(mod.listRecipients("channel-1").map((r) => r.userId)).toEqual(["alice@im.wechat"]);
    expect(mod.listRecipients("channel-2").map((r) => r.userId)).toEqual(["bob@im.wechat"]);
  });

  it("returns an empty list for a channel nobody has messaged", () => {
    expect(mod.listRecipients("channel-3")).toEqual([]);
  });
});
