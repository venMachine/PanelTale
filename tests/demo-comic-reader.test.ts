import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const examples = readFileSync(new URL("../apps/web/app/components/landing/LandingExamples.vue", import.meta.url), "utf8");
const reader = readFileSync(new URL("../apps/web/app/components/landing/DemoComicReader.vue", import.meta.url), "utf8");

describe("demo comic reader", () => {
  it("uses the fairytale and superhero demo covers", () => {
    expect(examples).toContain('id: "fairytale"');
    expect(examples).toContain('id: "superhero"');
    expect(examples).toContain(":src=\"page.images[0]\"");
    expect(examples).toContain("@click=\"readerPageId = page.id\"");
    expect(examples).not.toContain("story-manga");
  });

  it.each(["fairytale", "superhero"])("includes every %s page", (book) => {
    for (let page = 1; page <= 3; page += 1) {
      expect(existsSync(new URL(`../apps/web/public/demo-comics/${book}/page-${page}.webp`, import.meta.url))).toBe(true);
    }
  });

  it("supports paging, keyboard navigation and closing the dialog", () => {
    expect(reader).toContain('role="dialog"');
    expect(reader).toContain('aria-modal="true"');
    expect(reader).toContain('event.key === "ArrowLeft"');
    expect(reader).toContain('event.key === "ArrowRight"');
    expect(reader).toContain('event.key === "Escape"');
    expect(reader).toContain("previousActiveElement?.focus()");
  });
});
