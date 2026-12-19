import { describe, expect, it } from "vitest";
import { parseComicScript } from "../src/lib/generation/script";
import { storyPlanFromScript } from "../src/lib/generation/story-plan";
import { buildCoverPrompt, buildPagePrompt } from "../src/lib/generation/prompt";
import { expectationFromWriterInput } from "../src/lib/generation/script-writer";
import { fakeScript, previewInput, writerInput } from "./script-fixture";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe("валидированный page plan от автора", () => {
  it("сохраняет 20 страниц, исходные сцены и реальные связи соседей", async () => {
    const script = await fakeScript();
    const plan = storyPlanFromScript(script);
    expect(plan.pages).toHaveLength(20);
    expect(plan.pages.every((page) => page.panels.length >= 2)).toBe(true);
    expect(new Set(plan.pages.flatMap((page) => page.sourceSceneIndexes))).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7, 8]));
    for (const [index, page] of plan.pages.entries()) {
      expect(page.previousPageId).toBe(plan.pages[index - 1]?.pageId ?? null);
      expect(page.nextPageId).toBe(plan.pages[index + 1]?.pageId ?? null);
      expect(page.location).not.toBe(page.action);
      expect(page.outcome).not.toContain("Continue toward");
      expect(page.narrativeBeat).not.toContain("Transition");
      for (const [panelIndex, panel] of page.panels.entries()) {
        expect(panel.pageNumber).toBe(page.pageNumber);
        expect(panel.panelNumber).toBe(panelIndex + 1);
        if (panel.type === "silent") {
          expect(panel.safeZone).toBeNull();
          continue;
        }
        expect(panel.safeZone!.x).toBeGreaterThanOrEqual(panel.region.x);
        expect(panel.safeZone!.y).toBeGreaterThanOrEqual(panel.region.y);
        expect(panel.safeZone!.x + panel.safeZone!.width).toBeLessThanOrEqual(panel.region.x + panel.region.width);
        expect(panel.safeZone!.y + panel.safeZone!.height).toBeLessThanOrEqual(panel.region.y + panel.region.height);
      }
    }
  });

  it("финал содержит одну фактическую развязку с альбомом и реакцией", async () => {
    const script = await fakeScript();
    expect(script.pages.filter((page) => page.resolution)).toHaveLength(1);
    expect(script.pages.at(-1)?.action).toContain("album");
    expect(script.pages.at(-1)?.outcome).toContain("embraces Sasha");
    expect(script.pages.at(-1)?.panels.map((panel) => panel.type)).toEqual(["dialogue", "dialogue"]);
  });

  it("character bible различает людей и животное и фиксирует костюм", async () => {
    const script = await fakeScript();
    expect(script.characterBible["Джесика"]?.appearance).toContain("pink");
    expect(script.characterBible["Джесика"]?.reference).toContain("photo");
    expect(script.characterBible["Джесика"]?.emblem).toContain("diamond");
    expect(script.characterBible.Sasha?.hair).toBe("short dark hair");
    expect(script.characterBible.Sasha?.species).toBeNull();
    expect(script.characterBible.Busya?.species).toContain("dog");
    expect(script.characterBible.Busya?.coat).toContain("white");
  });

  it("локализует speaker и текст RU, EN и ZH", async () => {
    for (const locale of ["ru", "en", "zh"]) {
      const script = await fakeScript(previewInput({ locale }));
      const dialogue = script.pages[0]!.panels.find((panel) => panel.type === "dialogue")!;
      const narration = script.pages[0]!.panels.find((panel) => panel.type === "narration")!;
      expect(dialogue.speaker).toBe(locale === "ru" ? "Джесика" : locale === "en" ? "Jessica" : "杰西卡");
      expect(narration.speaker).toBe(locale === "ru" ? "Рассказчик" : locale === "en" ? "Narrator" : "旁白");
      expect(dialogue.text).not.toContain("�");
    }
  });

  it("отклоняет дубли реплик, ложную развязку и safeZone вне панели", async () => {
    const script = await fakeScript();
    const duplicate = clone(script);
    duplicate.pages[0]!.panels[1]!.text = duplicate.pages[1]!.panels[1]!.text;
    expect(() => parseComicScript(duplicate)).toThrow("Duplicate script line");

    const falseResolution = clone(script);
    falseResolution.pages[10]!.resolution = true;
    expect(() => parseComicScript(falseResolution)).toThrow("Exactly the final page");

    const escapedZone = clone(script);
    escapedZone.pages[0]!.panels[0]!.safeZone!.x = 0.9;
    expect(() => parseComicScript(escapedZone)).toThrow();

    const wrongSource = clone(script);
    wrongSource.pages[0]!.sourceSceneIndexes = [8];
    expect(() => parseComicScript(wrongSource, expectationFromWriterInput(writerInput()))).toThrow(/source scene/i);
  });
});

describe("единая панельная модель для prompts", () => {
  it("page prompt получает visual, region, safeZone и character bible", async () => {
    const input = previewInput();
    const script = await fakeScript(input);
    const prompt = buildPagePrompt({ ...input, script }, 6);
    expect(prompt).toContain(script.pages[5]!.panels[0]!.visual);
    expect(prompt).toContain("safeZone");
    expect(prompt).toContain("diamond-shaped");
    expect(prompt).toContain("Do not draw empty speech bubbles");
    expect(prompt).toContain("Absolutely no text");
  });

  it("raw cover не получает название, dedication или надписи", async () => {
    const input = previewInput();
    const script = await fakeScript(input);
    const prompt = buildCoverPrompt({ ...input, script });
    expect(prompt).not.toContain(`Exact title`);
    expect(prompt).not.toContain(`Dedication to include`);
    expect(prompt).toContain("added later by deterministic typesetting");
    expect(prompt).toContain("Absolutely no text");
  });

  it("appearanceEvent передаётся только как явное сценарное событие", async () => {
    const input = previewInput();
    const script = await fakeScript(input);
    expect(script.pages.every((page) => page.appearanceEvent === null)).toBe(true);
    script.pages[5]!.appearanceEvent = "The storm tears the jacket; Jessica repairs it with the same colors and emblem";
    expect(buildPagePrompt({ ...input, script }, 6)).toContain("Approved story-driven appearance event");
  });
});
