import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const card = readFileSync(new URL("../apps/web/app/components/account/OrderRowCard.vue", import.meta.url), "utf8");
const pagesRoute = readFileSync(new URL("../src/app/api/account/orders/[id]/pages/route.ts", import.meta.url), "utf8");

describe("account cover reader", () => {
  it("opens the reader from a generated cover before the full book is ready", () => {
    expect(card).toContain("const canRead = computed(() => Boolean(props.order.pageUrls?.length || props.order.coverUrl));");
    expect(pagesRoute).toContain('orderBy: { number: "asc" }');
    expect(pagesRoute).not.toContain("number: { gt: 0 }");
  });
});
