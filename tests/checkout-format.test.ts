import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const preview = readFileSync(new URL("../apps/web/app/pages/preview.vue", import.meta.url), "utf8");
const composable = readFileSync(new URL("../apps/web/app/composables/useBookDraft.ts", import.meta.url), "utf8");

describe("T-03 preview checkout format", () => {
  it("sends the format selected in preview through the checkout request", () => {
    const checkoutHandler = composable.match(/async function checkout\([\s\S]*?\n  \}/)?.[0] ?? "";
    expect(preview).toContain('await checkout(selectedFormat.value === "print" ? "PRINT" : "DIGITAL")');
    expect(checkoutHandler).toContain('headers: { "content-type": "application/json", ...authHeaders(ref) }');
    expect(checkoutHandler).toContain("body: JSON.stringify({ productKind })");
  });

  it("does not trigger a locked draft PATCH when the preview format query changes", () => {
    expect(composable).not.toContain("watch([occasionId, styleId, pageCount, format]");
  });

  it("keeps preview and server pricing on the same shared retail-price source", () => {
    expect(preview).toContain('import { formatRetailPrice, getRetailPrice } from "~/data/pricing"');
    expect(preview).toContain("priceLabel(selectedFormat.value)");
  });
});
