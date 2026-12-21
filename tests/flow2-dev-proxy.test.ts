import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Nuxt API development proxy", () => {
  it("sends same-origin API navigations to the configured API port", () => {
    const source = readFileSync(new URL("../apps/web/nuxt.config.ts", import.meta.url), "utf8");
    expect(source).toContain('target: "http://localhost:3101/api"');
  });
});
