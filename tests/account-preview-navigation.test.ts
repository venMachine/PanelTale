import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../apps/web/app/components/account/OrderRowCard.vue", import.meta.url), "utf8");

describe("account preview navigation", () => {
  it("offers the preview route for drafts and preview orders", () => {
    expect(source).toContain('["DRAFT", "PREVIEW_QUEUED", "PREVIEW_READY"].includes(props.order.status)');
    expect(source).toContain('v-if="canResume" :to="resumePath"');
    expect(source).toContain('return `${localePath("/preview")}?${query.toString()}`;');
  });

  it("does not show the reader action when there are no readable pages", () => {
    expect(source).toMatch(/class="pt-account-order-open"[\s\S]*?v-if="canRead"/);
  });
});
