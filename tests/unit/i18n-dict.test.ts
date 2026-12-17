import { describe, expect, it } from "vitest";
import { EN_TRANSLATIONS, ZH_TRANSLATIONS } from "@/lib/shared/i18n-dict";
import { EN_TRANSLATIONS as BASE_EN_TRANSLATIONS } from "@/lib/shared/i18n-dict/en";
import { openManagement } from "@/lib/shared/i18n-dict/open-management";

describe("english dictionary", () => {
  it("is the base english dictionary with no overriding layer", () => {
    expect(EN_TRANSLATIONS).toBe(BASE_EN_TRANSLATIONS);
  });

  it("falls back to the key for every open management entry", () => {
    const en = EN_TRANSLATIONS as Record<string, string>;
    for (const key of Object.keys(openManagement)) {
      expect(en[key] ?? key).toBe(key);
    }
  });
});

describe("open management dictionary", () => {
  it("translates the save failure in chinese", () => {
    expect(ZH_TRANSLATIONS["Failed to save config"]).toBe("保存配置失败");
  });
});

describe("system prompt segment dictionary", () => {
  it("keeps its status keys distinct from the git panel's added label", () => {
    expect(ZH_TRANSLATIONS["Segment added"]).toBe("新增");
    expect(ZH_TRANSLATIONS["Segment updated"]).toBe("已更新");
    expect(ZH_TRANSLATIONS["Segment removed"]).toBe("已移除");
    expect(ZH_TRANSLATIONS["Added"]).toBe("已新增");
  });
});
