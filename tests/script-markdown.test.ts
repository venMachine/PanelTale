import { describe, expect, it } from "vitest";
import { comicScriptToMarkdown } from "../src/lib/generation/script-markdown";
import { fakeScript, previewInput } from "./script-fixture";

describe("comicScriptToMarkdown", () => {
  it("renders all 20 pages with exact title, dedication and dialogue", async () => {
    const input = previewInput();
    const script = await fakeScript(input, 20);
    const md = comicScriptToMarkdown(script);

    expect(script.pages).toHaveLength(20);

    expect(md).toContain(`# ${script.title}`);
    expect(md).toContain(`**Локаль:** ${script.locale}`);
    expect(md).toContain(`**Количество страниц:** ${script.pageCount}`);

    const dedicationPanel = script.cover.panels.find((p) => p.type === "dedication");
    expect(dedicationPanel).toBeDefined();
    expect(md).toContain(`**Текст:** ${dedicationPanel!.text}`);

    const dialoguePanels = script.pages.flatMap((p) => p.panels).filter((p) => p.type === "dialogue");
    expect(dialoguePanels.length).toBeGreaterThan(0);
    for (const panel of dialoguePanels) {
      expect(panel.text).toBeTruthy();
      expect(md).toContain(`**Текст:** ${panel.text}`);
    }
  });

  it("renders silent panels without invented text", async () => {
    const script = await fakeScript(previewInput(), 20);
    const md = comicScriptToMarkdown(script);

    const silentPanels = script.pages.flatMap((p) => p.panels).filter((p) => p.type === "silent");
    expect(silentPanels.length).toBeGreaterThan(0);

    for (const panel of silentPanels) {
      expect(panel.text).toBeNull();
      expect(panel.speaker).toBeNull();
    }

    expect(md).toContain("*(без текста)*");

    const silentSection = md.split("*(без текста)*");
    expect(silentSection.length).toBe(silentPanels.length + 1);
  });

  it("includes page plan fields for every page", async () => {
    const script = await fakeScript(previewInput(), 20);
    const md = comicScriptToMarkdown(script);

    for (const page of script.pages) {
      expect(md).toContain(`## Страница ${page.pageNumber}`);
      expect(md).toContain(`**ID:** ${page.pageId}`);
      expect(md).toContain(`**Сцены-источники:** ${page.sourceSceneIndexes.join(", ")}`);
      expect(md).toContain(`**Локация:** ${page.location}`);
      expect(md).toContain(`**Цель:** ${page.goal}`);
      expect(md).toContain(`**Конфликт:** ${page.conflict}`);
      expect(md).toContain(`**Действие:** ${page.action}`);
      expect(md).toContain(`**Итог:** ${page.outcome}`);
      expect(md).toContain(`**Финальная:** ${page.resolution ? "да" : "нет"}`);
    }
  });

  it("preserves panel fields exactly without rewriting", async () => {
    const script = await fakeScript(previewInput(), 20);
    const md = comicScriptToMarkdown(script);

    for (const page of script.pages) {
      for (const panel of page.panels) {
        expect(md).toContain(`### Панель ${panel.panelNumber} (${panel.panelId})`);
        expect(md).toContain(`**Тип:** ${panel.type}`);
        expect(md).toContain(`**Визуал:** ${panel.visual}`);
        expect(md).toContain(`**План:** ${panel.shot}`);
        expect(md).toContain(`**Композиция:** ${panel.composition}`);
        expect(md).toContain(`**Действие:** ${panel.action}`);
        expect(md).toContain(`**Эмоция:** ${panel.emotion}`);
      }
    }
  });
});
