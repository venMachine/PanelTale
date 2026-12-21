import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../apps/web/app/pages/preview.vue", import.meta.url), "utf8");
const composable = readFileSync(new URL("../apps/web/app/composables/useBookDraft.ts", import.meta.url), "utf8");

function mountedBlocks(): string[] {
  return [...source.matchAll(/onMounted\(async \(\) => \{([\s\S]*?)\n\}\);/g)].map((match) => match[1] ?? "");
}

describe("preview cover start", () => {
  it("never starts cover generation when the page mounts", () => {
    const blocks = mountedBlocks();
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.every((block) => !block.includes("startPreview("))).toBe(true);
  });

  it("keeps generation in the explicit button handler", () => {
    const handler = source.match(/async function regeneratePreview\(\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(source).toContain('@click="regeneratePreview"');
    expect(handler).toContain("await startPreview();");
    expect(handler).toContain("previewReady.value");
  });

  it("shows progress, disables duplicate clicks and surfaces start failures", () => {
    expect(source).toContain("const previewPending = computed");
    expect(source).toContain(':disabled="previewStarting || previewPending || previewReady"');
    expect(source).toMatch(/\.real-preview\s*\{[^}]*object-fit:\s*contain/s);
    expect(source).toContain('class="real-preview-backdrop"');
    expect(source).toMatch(/\.real-preview-backdrop\s*\{[^}]*object-fit:\s*cover[^}]*opacity:/s);
    expect(source).not.toMatch(/\.real-preview-backdrop\s*\{[^}]*filter:/s);
    expect(source).toContain('class="cover-zoom-trigger"');
    expect(source).toContain('class="cover-zoom-modal"');
    expect(source).toContain("cursor: zoom-in");
    expect(source).toContain("cursor: zoom-out");
    expect(source).toContain("100dvh");
    expect(source).toContain('class="preview-feedback"');
    expect(source).toContain("previewStartError.value = t(`create.preview.genStatus.${previewStartErrorKey(error)}`)");
    expect(source).not.toMatch(/\.book-stage__status\s*\{[^}]*width:\s*1px/s);
    expect(composable).toContain("if (!res.ok) throw new Error");
  });

  it("opens the zoom using the unwrapped preview cover URL", () => {
    const handler = source.match(/function openCoverZoom\(\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(handler).toContain("previewState.value.coverUrl");
    expect(handler).not.toContain("!previewState.coverUrl");
    expect(source).not.toContain("cover-zoom-modal__close");
  });
});
