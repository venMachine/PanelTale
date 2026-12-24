import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("account cover placeholder", () => {
  it("never presents the fake-comic fixture as a real order cover", () => {
    const source = readFileSync("apps/web/app/components/account/OrderRowCard.vue", "utf8");

    expect(source).not.toContain("/fake-comic/cover.png");
    expect(source).toContain('v-if="order.coverUrl"');
  });
});
