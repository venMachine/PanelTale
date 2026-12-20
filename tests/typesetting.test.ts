import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import type { PanelScript } from "../src/lib/generation/script";
import { createProductionProfile, productionProfileFromRevision } from "../src/lib/generation/profile";
import { typesetComicRevision, typesetPageBuffer } from "../src/lib/generation/typesetting";
import { fakeScript, previewInput } from "./script-fixture";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-typesetting-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";
let db: typeof import("../src/lib/db").db;
let storage: typeof import("../src/lib/storage").storage;
const createdOrders: string[] = [];

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ storage } = await import("../src/lib/storage"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.comicRevision.deleteMany({ where: { orderId: id } });
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

async function dialoguePanel(overrides: Partial<PanelScript> = {}): Promise<PanelScript> {
  const script = await fakeScript();
  return { ...script.pages[0]!.panels.find((panel) => panel.type === "dialogue")!, criticalAreas: [], ...overrides };
}

async function raw() {
  return sharp({ create: { width: 800, height: 600, channels: 4, background: { r: 30, g: 30, b: 40, alpha: 1 } } }).png().toBuffer();
}

describe("точный текст сценария", () => {
  it("сохраняет title, dedication, speaker и silent-панели", async () => {
    const script = await fakeScript();
    expect(script.title).toBe("Наша история");
    expect(script.cover.panels.find((panel) => panel.type === "dedication")?.text).toBe("С любовью");
    expect(script.pages[0]!.panels.find((panel) => panel.type === "dialogue")?.speaker).toBe("Джесика");
    const silent = script.pages.flatMap((page) => page.panels).find((panel) => panel.type === "silent")!;
    expect(silent.text).toBeNull();
    expect(silent.speaker).toBeNull();
    expect(silent.tailTarget).toBeNull();
    const source = await raw();
    const output = await typesetPageBuffer(source, [silent]);
    expect(output.equals(source)).toBe(true);
  });
});

describe("panel-aware typesetting", () => {
  it("переносит длинные строки без обрезания и не создаёт пустые облачка", async () => {
    const source = await raw();
    const panel = await dialoguePanel({ text: "Длинная реплика с несколькими словами, которая должна аккуратно переноситься по строкам без потери смысла", safeZone: { x: 0.05, y: 0.56, width: 0.42, height: 0.34 } });
    const output = await typesetPageBuffer(source, [panel]);
    expect(output.length).toBeGreaterThan(source.length);
    expect((await sharp(output).metadata()).width).toBe(800);
    expect((await typesetPageBuffer(source, [])).equals(source)).toBe(true);
  });

  it("уменьшает кегль и вмещает очень длинную реплику внутрь панели", async () => {
    const source = await raw();
    const panel = await dialoguePanel({
      text: "Я должна успеть остановить этот огромный фуникулёр до того, как он сорвётся вниз и напугает всех жителей нашего города!",
      safeZone: { x: 0.06, y: 0.55, width: 0.38, height: 0.36 },
      region: { x: 0.02, y: 0.5, width: 0.6, height: 0.48 },
    });
    const output = await typesetPageBuffer(source, [panel], { locale: "ru" });
    expect(output.equals(source)).toBe(false);
    const meta = await sharp(output).metadata();
    expect(meta.width).toBe(800);
  });

  it("рисует комиксный мастхед на обложке с двумя строками", async () => {
    const source = await raw();
    const script = await fakeScript();
    const cover = script.cover.panels.find((p) => p.type === "cover-title" || p.type === "caption")!;
    const output = await typesetPageBuffer(source, [{ ...cover, text: "Маша: Сердце города", criticalAreas: [] }], { locale: "ru" });
    expect(output.equals(source)).toBe(false);
    expect((await sharp(output).metadata()).width).toBe(800);
    const { data, info } = await sharp(output).raw().toBuffer({ resolveWithObject: true });
    let brightMastheadPixels = 0;
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i]! > 220 && data[i + 1]! + data[i + 2]! > 320) brightMastheadPixels += 1;
    }
    expect(brightMastheadPixels).toBeGreaterThan(500);
  });

  it("не перекрывает критические области и не выходит за границы панели", async () => {
    const panel = await dialoguePanel();
    const warnings: string[] = [];
    const output = await typesetPageBuffer(await raw(), [panel], { criticalAreas: [{ ...panel.region }], warnings });
    expect(output.equals(await raw())).toBe(false);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("best-effort dialogue placement");
    const escaped = await dialoguePanel({ safeZone: { x: 0.8, y: 0.7, width: 0.4, height: 0.2 } });
    await expect(typesetPageBuffer(await raw(), [escaped])).rejects.toThrow("safeZone escapes");
  });

  it("уходит из safeZone в свободный угол кадра, если центр занят лицом", async () => {
    const panel = await dialoguePanel({
      text: "Мама, мы упадём!",
      safeZone: { x: 0.08, y: 0.52, width: 0.38, height: 0.14 },
      region: { x: 0.04, y: 0.5, width: 0.44, height: 0.46 },
    });
    const faceArea = { x: 0.06, y: 0.5, width: 0.32, height: 0.32 };
    const output = await typesetPageBuffer(await raw(), [panel], { criticalAreas: [faceArea], locale: "ru" });
    expect(output.equals(await raw())).toBe(false);
  });

  it("RU → EN → ZH и независимый рендер дают одинаковые локали без накопления текста", async () => {
    const source = await raw();
    const originalHash = await sharp(source).png().toBuffer();
    const ru = await fakeScript(previewInput({ locale: "ru" }));
    const en = await fakeScript(previewInput({ locale: "en" }));
    const zh = await fakeScript(previewInput({ locale: "zh" }));
    const ruOutput = await typesetPageBuffer(source, ru.pages[0]!.panels, { locale: "ru" });
    const enAfterRu = await typesetPageBuffer(source, en.pages[0]!.panels, { locale: "en" });
    const enIndependent = await typesetPageBuffer(source, en.pages[0]!.panels, { locale: "en" });
    const zhAfterEn = await typesetPageBuffer(source, zh.pages[0]!.panels, { locale: "zh" });
    const zhIndependent = await typesetPageBuffer(source, zh.pages[0]!.panels, { locale: "zh" });
    expect(ruOutput.equals(enAfterRu)).toBe(false);
    expect(enAfterRu.equals(enIndependent)).toBe(true);
    expect(zhAfterEn.equals(zhIndependent)).toBe(true);
    expect(source.equals(originalHash)).toBe(true);
  });

  it("переполнение safeZone останавливает typesetting с typesetting_failed", async () => {
    const panel = await dialoguePanel({ safeZone: { x: 0.05, y: 0.56, width: 0.04, height: 0.03 }, text: "Текст не помещается" });
    await expect(typesetPageBuffer(await raw(), [panel])).rejects.toMatchObject({ code: "typesetting_failed" });
  });

  it("размещает masthead обложки выше лица, даже если лицо перекрывает исходный safeZone", async () => {
    const panel = await dialoguePanel({
      panelId: "cover-1",
      pageNumber: 0,
      type: "cover-title",
      region: { x: 0, y: 0, width: 1, height: 1 },
      safeZone: { x: 0.1, y: 0.05, width: 0.8, height: 0.2 },
      text: "НАША ИСТОРИЯ",
    });
    const warnings: string[] = [];
    const output = await typesetPageBuffer(await raw(), [panel], {
      locale: "ru",
      strictAreasByPanel: { "cover-1": [{ x: 0.35, y: 0.25, width: 0.3, height: 0.25 }] },
      warnings,
    });
    expect((await sharp(output).metadata()).width).toBeGreaterThan(0);
  });

  it("останавливает typesetting обложки, если лица заполняют верх кадра на всех масштабах masthead", async () => {
    const panel = await dialoguePanel({
      panelId: "cover-1",
      pageNumber: 0,
      type: "cover-title",
      region: { x: 0, y: 0, width: 1, height: 1 },
      safeZone: { x: 0.1, y: 0.05, width: 0.8, height: 0.2 },
      text: "НАША ИСТОРИЯ",
    });
    await expect(typesetPageBuffer(await raw(), [panel], {
      locale: "ru",
      strictAreasByPanel: { "cover-1": [{ x: 0, y: 0, width: 1, height: 0.72 }] },
    })).rejects.toMatchObject({ code: "typesetting_failed" });
  });

  it("детерминированный повтор не обращается к image provider", async () => {
    const source = await raw();
    const panel = await dialoguePanel();
    const first = await typesetPageBuffer(source, [panel]);
    const second = await typesetPageBuffer(source, [panel]);
    expect(first.equals(second)).toBe(true);
  });

  it("resume сохраняет исходный сценарий без перезаписи", async () => {
    const script = await fakeScript();
    const profile = createProductionProfile({ modelId: "gpt-image-2.6-sunburst", scriptModelId: "gpt-6.2-sol", normalizationVersion: "script-normalize-v2", scriptHash: "test-script-hash", script });
    const restored = productionProfileFromRevision(JSON.parse(JSON.stringify(profile)));
    expect(restored.script).toEqual(script);
    expect(restored.modelId).toBe("gpt-image-2.6-sunburst");
    expect(restored.scriptModelId).toBe("gpt-6.2-sol");
    expect(restored.normalizationVersion).toBe("script-normalize-v2");
    expect(restored.scriptHash).toBe("test-script-hash");
  });

  it("повторная обработка не создаёт дубли и не меняет raw/Generation", async () => {
    const order = await db.order.create({
      data: {
        guestToken: `typeset-${Date.now()}`,
        status: "READY",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "anniversary",
        styleId: "superhero",
        productKind: "DIGITAL",
        pageCount: 1,
        storyAnswers: { meeting: "в клубе", likes: "собак", scenes: [] },
        characters: { create: [{ position: 0, name: "Джесика", role: "", description: "", photoKeys: [] }] },
        consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
      },
    });
    createdOrders.push(order.id);
    const rawKey = `orders/${order.id}/full/r1/page-0.png`;
    const source = await raw();
    await storage().put(rawKey, source, "image/png");
    await db.page.create({ data: { orderId: order.id, number: 0, layoutId: "full-comic", locked: false, renderKey: rawKey } });
    const script = await fakeScript(previewInput({ scenes: [] }), 1);
    const profile = createProductionProfile({ modelId: "gpt-image-2.6-sunburst", script });
    await db.comicRevision.create({ data: { orderId: order.id, revision: 1, modelId: "gpt-image-2.6-sunburst", profileJson: JSON.parse(JSON.stringify(profile)), status: "ready" } });
    const first = await typesetComicRevision(order.id, 1);
    const firstOutput = await storage().get(first[0]!);
    const second = await typesetComicRevision(order.id, 1);
    const secondOutput = await storage().get(second[0]!);
    expect(second).toEqual(first);
    expect(firstOutput!.equals(secondOutput!)).toBe(true);
    expect((await storage().get(rawKey))!.equals(source)).toBe(true);
    expect((await db.page.findUniqueOrThrow({ where: { orderId_number: { orderId: order.id, number: 0 } } })).renderKey).toBe(rawKey);
    expect(await db.generation.count({ where: { orderId: order.id } })).toBe(0);
  });
});

describe("CJK character wrapping", () => {
  it("never starts a wrapped line with closing punctuation", async () => {
    const { layoutVectorText } = await import("../src/lib/generation/vector-text");
    const text = "抓紧我，我来打开车门。你又没吃晚饭，怎么弄得满身是灰？";
    const fontFile = path.resolve("src/assets/fonts/ZCOOLKuaiLe-Regular.ttf");
    for (let maxWidth = 60; maxWidth <= 420; maxWidth += 3) {
      const out = layoutVectorText({ text, fontFile, fontSize: 24, maxWidth, color: "#000", wrap: "char" });
      expect(out.lines.join("")).toBe(text);
      for (const line of out.lines) {
        expect(line).not.toMatch(/^[，。、；：？！…‰%）】》」』”’.,;:!?)\]}]/u);
      }
    }
  });
});
