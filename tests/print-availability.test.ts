import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const nuxtConfig = readFileSync(new URL("../apps/web/nuxt.config.ts", import.meta.url), "utf8");
const bookQuery = readFileSync(new URL("../apps/web/app/composables/useBookQuery.ts", import.meta.url), "utf8");
const landingPrices = readFileSync(new URL("../apps/web/app/components/landing/LandingPrices.vue", import.meta.url), "utf8");
const preview = readFileSync(new URL("../apps/web/app/pages/preview.vue", import.meta.url), "utf8");

describe("T-04 frontend print availability", () => {
  it("publishes PRINT_ENABLED through the existing Nuxt public runtime config with a false default", () => {
    expect(nuxtConfig).toContain('printEnabled: process.env.PRINT_ENABLED === "true" || process.env.PRINT_ENABLED === "1"');
  });

  it("combines the server flag with the RU region and hides both print cards", () => {
    expect(bookQuery).toContain('locale.value === "ru" && config.public.printEnabled === true');
    expect(landingPrices).toContain('v-if="printAvailable"');
    expect(landingPrices).not.toContain('v-if="locale === \'ru\'"');
    expect(preview).toContain("printAvailable.value ? [\"print\", \"digital\"] : [\"digital\"]");
  });
});
