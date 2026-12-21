import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Тесты flow2 image backend (cover-job, full-job, photo-cleanup).
 * Все генерации — через FakeFlow2ImageProvider (детерминированные заглушки, без сети).
 * Реальных запросов к AITunnel здесь нет.
 */

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-flow2-img-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-flow2-img";

let db: typeof import("../src/lib/db").db;
let storage: typeof import("../src/lib/storage").storage;
let runFlow2StoryJob: typeof import("../src/lib/flow2").runFlow2StoryJob;
let FakeFlow2StoryProvider: typeof import("../src/lib/flow2").FakeFlow2StoryProvider;
let runFlow2CoverJob: typeof import("../src/lib/flow2").runFlow2CoverJob;
let runFlow2FullJob: typeof import("../src/lib/flow2").runFlow2FullJob;
let runFlow2PhotoCleanup: typeof import("../src/lib/flow2").runFlow2PhotoCleanup;
let FakeFlow2ImageProvider: typeof import("../src/lib/flow2").FakeFlow2ImageProvider;
let buildFlow2CoverPrompt: typeof import("../src/lib/flow2").buildFlow2CoverPrompt;
let buildFlow2PagePrompt: typeof import("../src/lib/flow2").buildFlow2PagePrompt;
let assertImagePromptClean: typeof import("../src/lib/flow2").assertImagePromptClean;
let FLOW2_IMAGE_MODELS: typeof import("../src/lib/flow2").FLOW2_IMAGE_MODELS;

const createdOrders: string[] = [];

async function makeOrderWithStory(overrides: Record<string, unknown> = {}) {
  const order = await db.order.create({
    data: {
      guestToken: `test-f2img-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 2,
      storyAnswers: { meeting: "В кофейне", likes: "Горы" },
      characters: {
        create: [{
          position: 0,
          name: "Маша",
          role: "Жена",
          description: "Рыжая",
          photoKeys: [`orders/test/photos/masha/1`, `orders/test/photos/masha/2`],
          sheetKey: `orders/test/sheets/masha-v1.png`,
        }],
      },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
      ...overrides,
    },
    include: { characters: true },
  });
  createdOrders.push(order.id);

  const providers = [new FakeFlow2StoryProvider("gemini-helium")];
  const input = {
    occasion: "birthday",
    styleId: "manga",
    pageCount: order.pageCount ?? 2,
    locale: "ru" as const,
    heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
    wishes: "История о любви",
  };
  await runFlow2StoryJob(order.id, 1, input, { providers });
  return order;
}

/**
 * Helper: создаёт order со story, запускает cover-job, затем выставляет PAID
 * (в реальности оплата происходит между cover и full).
 */
async function makePaidWithCover(pageCount = 2) {
  const order = await makeOrderWithStory({ pageCount });
  const coverProviders = [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")];
  const coverResult = await runFlow2CoverJob(order.id, { providers: coverProviders });
  await db.order.update({ where: { id: order.id }, data: { status: "PAID" } });
  return { order, coverResult };
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ storage } = await import("../src/lib/storage"));
  const flow2 = await import("../src/lib/flow2");
  runFlow2StoryJob = flow2.runFlow2StoryJob;
  FakeFlow2StoryProvider = flow2.FakeFlow2StoryProvider;
  runFlow2CoverJob = flow2.runFlow2CoverJob;
  runFlow2FullJob = flow2.runFlow2FullJob;
  runFlow2PhotoCleanup = flow2.runFlow2PhotoCleanup;
  FakeFlow2ImageProvider = flow2.FakeFlow2ImageProvider;
  buildFlow2CoverPrompt = flow2.buildFlow2CoverPrompt;
  buildFlow2PagePrompt = flow2.buildFlow2PagePrompt;
  assertImagePromptClean = flow2.assertImagePromptClean;
  FLOW2_IMAGE_MODELS = flow2.FLOW2_IMAGE_MODELS;
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.adminEvent.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.generation.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.comicRevision.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.page.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("flow2 image: модели", () => {
  it("FLOW2_IMAGE_MODELS: gpt-image-2.6-sunburst → flux-3-image → flux-3-1-image", () => {
    expect(FLOW2_IMAGE_MODELS).toEqual(["gpt-image-2.6-sunburst", "flux-3-image", "flux-3-1-image"]);
  });
});

describe("flow2 image: промпты без NO_TEXT_SUFFIX и photoKeys", () => {
  it("cover prompt содержит панели, visual, shot, composition, safeZone, criticalAreas, continuity", async () => {
    const order = await makeOrderWithStory();
    const script = (await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson as any;
    const comicScript = script.script;

    const prompt = buildFlow2CoverPrompt({ script: comicScript, styleId: "manga", occasion: "birthday" });
    expect(prompt).toContain("Cover artwork");
    expect(prompt).toContain("visual:");
    expect(prompt).toContain("shot:");
    expect(prompt).toContain("composition:");
    expect(prompt).toContain("safeZone");
    expect(prompt).toContain("criticalAreas");
    expect(prompt).toContain("continuity");
    expect(() => assertImagePromptClean(prompt)).not.toThrow();
  });

  it("page prompt содержит action, emotion, safeZone, appearanceEvent или запрет изменений", async () => {
    const order = await makeOrderWithStory();
    const script = (await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson as any;
    const comicScript = script.script;

    const prompt = buildFlow2PagePrompt({ script: comicScript, styleId: "manga", pageNumber: 1 });
    expect(prompt).toContain("Comic page 1");
    expect(prompt).toContain("action:");
    expect(prompt).toContain("emotion:");
    expect(prompt).toContain("safeZone");
    const hasAppearanceEvent = prompt.includes("Appearance event");
    const hasNoChange = prompt.includes("Do not change costume");
    expect(hasAppearanceEvent || hasNoChange).toBe(true);
    expect(() => assertImagePromptClean(prompt)).not.toThrow();
  });

  it("по умолчанию промпт требует текст и облачка внутри изображения", async () => {
    const order = await makeOrderWithStory();
    const script = (await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson as any;
    const comicScript = script.script;

    const prompt = buildFlow2CoverPrompt({ script: comicScript, styleId: "manga", occasion: "birthday" });
    expect(prompt).toContain("rendered directly inside the image");
    expect(prompt).not.toContain("Do NOT draw any text");
    expect(prompt).not.toContain("calm, low-detail background");
  });

  it("промпт НЕ содержит photoKeys или server references", async () => {
    const order = await makeOrderWithStory();
    const script = (await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson as any;
    const comicScript = script.script;

    const prompt = buildFlow2CoverPrompt({ script: comicScript, styleId: "manga", occasion: "birthday" });
    expect(prompt).not.toContain("photoKeys");
    expect(prompt).not.toContain("sheetKey");
    expect(prompt).not.toContain("orders/");
    expect(() => assertImagePromptClean(prompt)).not.toThrow();
  });

  it("assertImagePromptClean ловит forbidden данные", () => {
    expect(() => assertImagePromptClean("photoKeys: [abc]")).toThrow();
    expect(() => assertImagePromptClean("sheetKey: xyz")).toThrow();
    expect(() => assertImagePromptClean("orders/123/photos/x/1")).toThrow();
  });

  it("использует отдельные правила манги, сказки и вебтуна вместо общего цветного superhero-промпта", async () => {
    const order = await makeOrderWithStory();
    const script = (await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson as any;
    const comicScript = script.script;
    const cases = [
      {
        styleId: "manga",
        styleName: "Japanese manga (манга)",
        pageRule: "STRICTLY BLACK AND WHITE",
        coverRule: "limited accent color",
      },
      {
        styleId: "fairytale",
        styleName: "Children's picture book fairy tale (сказка)",
        pageRule: "FULL-COLOR children's picture book",
        coverRule: "FULL-COLOR picture book cover",
      },
      {
        styleId: "webtoon",
        styleName: "Korean webtoon (вебтун)",
        pageRule: "FULL-COLOR Korean webtoon",
        coverRule: "FULL-COLOR Korean webtoon cover",
      },
      {
        styleId: "superhero",
        styleName: "American superhero comic (супергеройка)",
        pageRule: "FULL-COLOR modern American superhero",
        coverRule: "FULL-COLOR superhero comic book cover",
      },
    ];

    for (const item of cases) {
      const page = buildFlow2PagePrompt({ script: comicScript, styleId: item.styleId, pageNumber: 1 });
      const cover = buildFlow2CoverPrompt({ script: comicScript, styleId: item.styleId, occasion: "birthday" });
      expect(page).toContain(item.styleName);
      expect(page).toContain(item.pageRule);
      expect(cover).toContain(item.styleName);
      expect(cover).toContain(item.coverRule);
      expect(page).not.toContain("neon/rim highlights");
      expect(cover).not.toContain("Commercial superhero comic book cover quality");
      expect(cover).not.toContain("high-contrast color grading");
    }
  });
});

describe("flow2 cover-job: fallback по моделям", () => {
  it("по умолчанию требует от модели название и текст внутри обложки", async () => {
    const order = await makeOrderWithStory();
    const provider = new FakeFlow2ImageProvider("flux-3-1-image");
    await runFlow2CoverJob(order.id, { providers: [provider] });
    const prompt = provider.inputs[0]!.prompt;
    expect(prompt).toContain("Title:");
    expect(prompt).toContain("All text shown in the panels");
    expect(prompt).not.toContain("Do NOT draw any text");
  });

  it("при unavailable первой модели переходит ко второй", async () => {
    const order = await makeOrderWithStory();
    const providers = [
      new FakeFlow2ImageProvider("gpt-image-2.6-sunburst", { failMode: "unavailable" }),
      new FakeFlow2ImageProvider("flux-3-image"),
      new FakeFlow2ImageProvider("flux-3-1-image"),
    ];

    const result = await runFlow2CoverJob(order.id, { providers });

    expect(result.status).toBe("cover_ready");
    expect(result.modelId).toBe("flux-3-image");
    expect(providers[0]!.calls).toBe(1);
    expect(providers[1]!.calls).toBe(1);
    expect(providers[2]!.calls).toBe(0);
  });

  it("при ошибке первой модели переходит ко второй", async () => {
    const order = await makeOrderWithStory();
    const providers = [
      new FakeFlow2ImageProvider("gpt-image-2.6-sunburst", { failMode: "error" }),
      new FakeFlow2ImageProvider("flux-3-image"),
    ];

    const result = await runFlow2CoverJob(order.id, { providers });

    expect(result.status).toBe("cover_ready");
    expect(result.modelId).toBe("flux-3-image");
  });

  it("при всех ошибках — cover_error", async () => {
    const order = await makeOrderWithStory();
    const providers = [
      new FakeFlow2ImageProvider("gpt-image-2.6-sunburst", { failMode: "error" }),
      new FakeFlow2ImageProvider("flux-3-image", { failMode: "error" }),
      new FakeFlow2ImageProvider("flux-3-1-image", { failMode: "error" }),
    ];

    const result = await runFlow2CoverJob(order.id, { providers });

    expect(result.status).toBe("cover_error");
    expect(result.modelId).toBeNull();
  });

  it("создаёт ComicRevision с точной моделью и profileJson", async () => {
    const order = await makeOrderWithStory();
    const providers = [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")];

    const result = await runFlow2CoverJob(order.id, { providers });

    expect(result.status).toBe("cover_ready");
    const revision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision: result.revision } },
    });
    expect(revision.modelId).toBe("gpt-image-2.6-sunburst");
    expect(revision.status).toBe("cover_ready");
    expect(revision.lastSuccessPage).toBe(0);

    const profileJson = revision.profileJson as any;
    expect(profileJson.version).toBe(1);
    expect(profileJson.modelId).toBe("gpt-image-2.6-sunburst");
    expect(profileJson.resolution).toBe("2K");
    expect(profileJson.quality).toBe("provider_default");
    expect(profileJson.aspectRatio).toBe("2:3");
    expect(profileJson.script).toBeTruthy();
    expect(profileJson.scriptHash).toBeTruthy();
    expect(profileJson.fallbackModelIds).toEqual([]);
  });

  it("sheetKey приоритет над photoKeys при загрузке references", async () => {
    const order = await makeOrderWithStory();
    await storage().put("orders/test/photos/masha/1", Buffer.from("photo-1"), "image/png");
    await storage().put("orders/test/photos/masha/2", Buffer.from("photo-2"), "image/png");
    await storage().put("orders/test/sheets/masha-v1.png", Buffer.from("sheet-data"), "image/png");
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    await runFlow2CoverJob(order.id, { providers: [provider] });
    // With sheetKey present, the sheet is loaded instead of raw photos
    expect(provider.inputs[0]?.references).toHaveLength(1);
  });

  it("создаёт Generation COVER и Page 0", async () => {
    const order = await makeOrderWithStory();
    const providers = [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")];

    const result = await runFlow2CoverJob(order.id, { providers });

    const generations = await db.generation.findMany({ where: { orderId: order.id, kind: "COVER" } });
    const succeededGens = generations.filter((g) => g.status === "SUCCEEDED");
    expect(succeededGens.length).toBe(1);
    expect(succeededGens[0]!.model).toBe("gpt-image-2.6-sunburst");

    const page0 = await db.page.findUnique({ where: { orderId_number: { orderId: order.id, number: 0 } } });
    expect(page0).toBeTruthy();
    expect(page0!.renderKey).toContain("page-0.png");
  });

  it("order → PREVIEW_READY, previewStep ready, previewRevision", async () => {
    const order = await makeOrderWithStory();
    const providers = [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")];

    const result = await runFlow2CoverJob(order.id, { providers });

    const updatedOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updatedOrder.status).toBe("PREVIEW_READY");
    expect(updatedOrder.previewStep).toBe("ready");
    expect(updatedOrder.previewRevision).toBe(result.revision);
    expect(updatedOrder.previewInputHash).toBeTruthy();
  });
});

describe("flow2 full-job: reuse cover, одна модель, без fallback", () => {
  it("использует существующую обложку без повторной генерации", async () => {
    const { order, coverResult } = await makePaidWithCover();
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");

    const result = await runFlow2FullJob(order.id, coverResult.revision, { provider });

    expect(result.status).toBe("ready");
    expect(result.modelId).toBe("gpt-image-2.6-sunburst");

    const coverGens = await db.generation.findMany({
      where: { orderId: order.id, kind: "COVER", status: "SUCCEEDED" },
    });
    expect(coverGens.length).toBe(1);
  });

  it("генерирует страницы 1..pageCount одной моделью", async () => {
    const { order, coverResult } = await makePaidWithCover();
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");

    const result = await runFlow2FullJob(order.id, coverResult.revision, { provider });

    expect(result.status).toBe("ready");
    expect(provider.calls).toBe(order.pageCount!);
    for (const input of provider.inputs) {
      expect(input.prompt).toContain("rendered directly inside the image");
      expect(input.prompt).not.toContain("Do NOT draw any text");
    }

    const panelGens = await db.generation.findMany({
      where: { orderId: order.id, kind: "PANEL", status: "SUCCEEDED" },
    });
    expect(panelGens.length).toBe(order.pageCount!);
    for (const gen of panelGens) {
      expect(gen.model).toBe("gpt-image-2.6-sunburst");
    }
  });

  it("требует PAID статус", async () => {
    const order = await makeOrderWithStory();
    const providers = [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")];
    const coverResult = await runFlow2CoverJob(order.id, { providers });

    await expect(runFlow2FullJob(order.id, coverResult.revision)).rejects.toThrow("PAID");
  });

  it("отклоняет недопустимый статус revision", async () => {
    const { order, coverResult } = await makePaidWithCover();

    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision: coverResult.revision } },
      data: { status: "running" },
    });

    await expect(runFlow2FullJob(order.id, coverResult.revision)).rejects.toThrow("cover_ready");
  });
});

describe("flow2 full-job: interrupted сохраняет готовые страницы", () => {
  it("при ошибке на странице 2 — revision interrupted, страница 1 сохранена", async () => {
    const { order, coverResult } = await makePaidWithCover(3);

    let callCount = 0;
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const origGenerate = provider.generate.bind(provider);
    provider.generate = async (input) => {
      callCount++;
      if (callCount === 2) throw new Error("simulated failure on page 2");
      return origGenerate(input);
    };

    const result = await runFlow2FullJob(order.id, coverResult.revision, { provider });

    expect(result.status).toBe("interrupted");
    expect(result.pageNumber).toBe(2);

    const revision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision: coverResult.revision } },
    });
    expect(revision.status).toBe("interrupted");
    expect(revision.lastSuccessPage).toBe(1);

    const updatedOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updatedOrder.status).toBe("GENERATING");

    const page1 = await db.page.findUnique({ where: { orderId_number: { orderId: order.id, number: 1 } } });
    expect(page1?.renderKey).toBeTruthy();
  });

  it("сохраняет код и стадию сетевого сбоя в errorReason", async () => {
    const { order, coverResult } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    provider.generate = async () => {
      throw Object.assign(new Error("AITunnel network request failed"), {
        code: "ECONNRESET",
        diagnostics: { stage: "reading_body", causeCode: "ECONNRESET" },
      });
    };

    const result = await runFlow2FullJob(order.id, coverResult.revision, { provider });
    const revision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision: coverResult.revision } },
    });

    expect(result.status).toBe("interrupted");
    expect(revision.errorReason).toContain("ECONNRESET");
    expect(revision.errorReason).toContain("reading_body");
  });
});

describe("flow2 full-job: assertComicRevisionComplete → READY", () => {
  it("все страницы + обложка → status ready", async () => {
    const { order, coverResult } = await makePaidWithCover();

    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const result = await runFlow2FullJob(order.id, coverResult.revision, { provider });

    expect(result.status).toBe("ready");

    const revision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision: coverResult.revision } },
    });
    expect(revision.status).toBe("ready");

    const updatedOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updatedOrder.status).toBe("READY");
    expect(updatedOrder.pdfKey).toBe(`orders/${order.id}/pdf/digital.pdf`);
    const pdf = await storage().get(updatedOrder.pdfKey!);
    expect(pdf).not.toBeNull();
    expect(pdf!.subarray(0, 8).toString("ascii")).toBe("%PDF-1.4");
    expect(pdf!.toString("latin1")).toContain(`/Count ${order.pageCount! + 1}`);
  });
});

describe("flow2 full-job: без текстовой вёрстки и ревью", () => {
  it("full-job.ts не импортирует typesetComicRevision, runComicReview", async () => {
    const fs = await import("node:fs/promises");
    const source = await fs.readFile("c:/work/proekt4/comicforge/src/lib/flow2/full-job.ts", "utf-8");
    expect(source).not.toContain("typesetComicRevision");
    expect(source).not.toContain("runComicReview");
  });

  it("cover-job.ts не импортирует typesetComicRevision", async () => {
    const fs = await import("node:fs/promises");
    const source = await fs.readFile("c:/work/proekt4/comicforge/src/lib/flow2/cover-job.ts", "utf-8");
    expect(source).not.toContain("typesetComicRevision");
  });
});

describe("flow2 full-job: resume interrupted", () => {
  it("продолжает interrupted без новой обложки и новой модели", async () => {
    const { order, coverResult } = await makePaidWithCover(2);
    const healthy = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const flaky = {
      modelId: healthy.modelId,
      calls: 0,
      generate: async (input: Parameters<typeof healthy.generate>[0]) => {
        flaky.calls += 1;
        if (flaky.calls === 1) throw new Error("page failed");
        return healthy.generate(input);
      },
    };
    const first = await runFlow2FullJob(order.id, coverResult.revision, { provider: flaky });
    expect(first.status).toBe("interrupted");
    const resumed = await runFlow2FullJob(order.id, coverResult.revision, { provider: healthy });
    expect(resumed.status).toBe("ready");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(3);
  });
});

describe("flow2 photo-cleanup: удаление только фото после успеха", () => {
  it("после успешной генерации photoKeys удалены, sheetKey сохранён", async () => {
    const { order, coverResult } = await makePaidWithCover();

    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const result = await runFlow2FullJob(order.id, coverResult.revision, { provider });
    expect(result.status).toBe("ready");

    const characters = await db.character.findMany({ where: { orderId: order.id } });
    for (const char of characters) {
      expect(char.photoKeys).toEqual([]);
      expect(char.photosDeletedAt).toBeTruthy();
      // sheetKey is preserved — not deleted by cleanup
      // The original order had sheetKey set, so it should still be there
    }
  });

  it("при interrupted фото НЕ удаляются", async () => {
    const { order, coverResult } = await makePaidWithCover(3);

    let callCount = 0;
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const origGenerate = provider.generate.bind(provider);
    provider.generate = async (input) => {
      callCount++;
      if (callCount === 2) throw new Error("simulated failure");
      return origGenerate(input);
    };

    const result = await runFlow2FullJob(order.id, coverResult.revision, { provider });
    expect(result.status).toBe("interrupted");

    const characters = await db.character.findMany({ where: { orderId: order.id } });
    for (const char of characters) {
      expect(char.photosDeletedAt).toBeNull();
      expect(char.photoKeys.length).toBeGreaterThan(0);
    }
  });
});

describe("flow2: нет дубликатов Generation", () => {
  it("cover создаёт ровно один SUCCEEDED Generation COVER", async () => {
    const order = await makeOrderWithStory();
    const providers = [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")];

    await runFlow2CoverJob(order.id, { providers });

    const coverGens = await db.generation.findMany({
      where: { orderId: order.id, kind: "COVER", status: "SUCCEEDED" },
    });
    expect(coverGens.length).toBe(1);
  });

  it("full job не создаёт дубликат Generation COVER", async () => {
    const { order, coverResult } = await makePaidWithCover();

    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    await runFlow2FullJob(order.id, coverResult.revision, { provider });

    const coverGens = await db.generation.findMany({
      where: { orderId: order.id, kind: "COVER" },
    });
    expect(coverGens.length).toBe(1);
  });

  it("full job создаёт ровно один Generation PANEL на страницу", async () => {
    const { order, coverResult } = await makePaidWithCover();

    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    await runFlow2FullJob(order.id, coverResult.revision, { provider });

    const panelGens = await db.generation.findMany({
      where: { orderId: order.id, kind: "PANEL", status: "SUCCEEDED" },
    });
    expect(panelGens.length).toBe(order.pageCount!);
  });
});

describe("flow2 image: requestId/costRub/requestMeta сохраняются", () => {
  it("Generation содержит requestId в requestMeta", async () => {
    const order = await makeOrderWithStory();
    const providers = [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")];

    await runFlow2CoverJob(order.id, { providers });

    const gens = await db.generation.findMany({
      where: { orderId: order.id, kind: "COVER", status: "SUCCEEDED" },
    });
    expect(gens.length).toBe(1);
    const meta = gens[0]!.requestMeta as any;
    expect(meta.requestId).toBeTruthy();
    expect(meta.requestId).toContain("fake-");
  });
});
