import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { previewStartErrorKey } from "../apps/web/app/composables/useBookDraft";

describe("preview start errors", () => {
  it("distinguishes the preview quota from a generation failure", () => {
    expect(previewStartErrorKey(new Error("preview_quota_exceeded"))).toBe("quotaExceeded");
    expect(previewStartErrorKey(new Error("preview_start_failed"))).toBe("error");
    expect(previewStartErrorKey(null)).toBe("error");
  });

  it("uses the specific message and provides all locales", () => {
    const page = readFileSync("apps/web/app/pages/preview.vue", "utf8");
    expect(page).toContain("previewStartErrorKey(error)");
    for (const locale of ["ru", "en", "zh"]) {
      const messages = JSON.parse(readFileSync(`apps/web/i18n/locales/${locale}.json`, "utf8"));
      expect(messages.create.preview.genStatus.quotaExceeded).toBeTruthy();
    }
  });
});
