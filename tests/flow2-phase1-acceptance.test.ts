import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Phase 1 acceptance tests.
 * All mocks/fixtures, no network calls.
 */

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-phase1-accept-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-phase1";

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
let ensureCharacterSheets: typeof import("../src/lib/flow2").ensureCharacterSheets;
let runVlmQa: typeof import("../src/lib/flow2").runVlmQa;
let annotateSafeZones: typeof import("../src/lib/flow2").annotateSafeZones;
let loadFlow2ImageReferences: typeof import("../src/lib/flow2/image-provider").loadFlow2ImageReferences;

const createdOrders: string[] = [];

async function makeOrderWithStory(overrides: Record<string, unknown> = {}) {
  const order = await db.order.create({
    data: {
      guestToken: `test-p1-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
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
          photoKeys: [`orders/test-p1/photos/masha/1`],
          sheetKey: null,
        }],
      },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
      ...overrides,
    },
    include: { characters: true },
  });
  createdOrders.push(order.id);

  const providers = [new FakeFlow2StoryProvider("gpt-6.2-sol")];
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
  ensureCharacterSheets = flow2.ensureCharacterSheets;
  runVlmQa = flow2.runVlmQa;
  annotateSafeZones = flow2.annotateSafeZones;
  ({ loadFlow2ImageReferences } = await import("../src/lib/flow2/image-provider"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.adminEvent.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.generation.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.comicRevision.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.page.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.previewQuota.deleteMany({ where: { subject: { startsWith: "ip:" } } }).catch(() => {});
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("acceptance: art-only prompt mode", () => {
  it("default art-only: no text instructions, calm background safeZone", async () => {
    const order = await makeOrderWithStory();
    const storyJson = (await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson as any;
    const script = storyJson.script;

    const prompt = buildFlow2CoverPrompt({ script, styleId: "manga", occasion: "birthday" });
    expect(prompt).toContain("Do NOT draw any text");
    expect(prompt).toContain("calm, low-detail background");
    expect(prompt).not.toContain("render the exact text");
  });

  it("in-image mode: render text inside safeZone", async () => {
    const order = await makeOrderWithStory();
    const storyJson = (await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson as any;
    const script = storyJson.script;

    const prompt = buildFlow2CoverPrompt({ script, styleId: "manga", occasion: "birthday", textMode: "in-image" });
    expect(prompt).toContain("rendered directly inside the image");
    expect(prompt).not.toContain("Do NOT draw any text");
  });

  it("retryInstruction appended to prompt", async () => {
    const order = await makeOrderWithStory();
    const storyJson = (await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson as any;
    const script = storyJson.script;

    const prompt = buildFlow2CoverPrompt({
      script, styleId: "manga", occasion: "birthday",
      retryInstruction: "Make the background warmer",
    });
    expect(prompt).toContain("RETRY INSTRUCTION: Make the background warmer");
  });
});

describe("acceptance: raw+typeset+renderKey", () => {
  it("cover-job saves raw and typeset page, renderKey points to final", async () => {
    const order = await makeOrderWithStory();
    const providers = [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")];

    const result = await runFlow2CoverJob(order.id, { providers });
    expect(result.status).toBe("cover_ready");

    const page0 = await db.page.findUnique({ where: { orderId_number: { orderId: order.id, number: 0 } } });
    expect(page0?.renderKey).toContain("page-0.png");

    // Raw should also be saved
    const rawKey = `orders/${order.id}/full/r${result.revision}/raw-page-0.png`;
    const rawBuf = await storage().get(rawKey);
    expect(rawBuf).toBeTruthy();
  });

  it("full-job saves raw and typeset pages and Page.renderKey points to typeset", async () => {
    const order = await makeOrderWithStory({ pageCount: 1 });
    const cover = await runFlow2CoverJob(order.id, { providers: [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")] });
    await db.order.update({ where: { id: order.id }, data: { status: "PAID" } });

    const result = await runFlow2FullJob(order.id, cover.revision, {
      provider: new FakeFlow2ImageProvider("gpt-image-2.6-sunburst"),
    });
    expect(result.status).toBe("ready");

    const rawKey = `orders/${order.id}/full/r${cover.revision}/raw-page-1.png`;
    const finalKey = `orders/${order.id}/full/r${cover.revision}/page-1.png`;
    const raw = await storage().get(rawKey);
    const final = await storage().get(finalKey);
    const page = await db.page.findUniqueOrThrow({ where: { orderId_number: { orderId: order.id, number: 1 } } });

    expect(raw).toBeTruthy();
    expect(final).toBeTruthy();
    expect(page.renderKey).toBe(finalKey);
    expect(final!.equals(raw!)).toBe(false);
  });
});

describe("acceptance: character sheet + priority", () => {
  it("ensureCharacterSheets generates sheet for character with photos and no sheet", async () => {
    const order = await makeOrderWithStory();
    await storage().put("orders/test-p1/photos/masha/1", Buffer.from("photo-data"), "image/png");

    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const result = await ensureCharacterSheets(order, provider, { revision: 1 });

    expect(result.sheetsGenerated).toBe(1);
    expect(result.charactersProcessed).toBe(1);

    const character = await db.character.findFirst({ where: { orderId: order.id } });
    expect(character?.sheetKey).toContain("char-");
    expect(character?.sheetKey).toContain(".png");
  });

  it("loadFlow2ImageReferences: sheetKey priority over photos, limit 4", async () => {
    const order = await makeOrderWithStory();
    await storage().put("orders/test-p1/photos/masha/1", Buffer.from("photo"), "image/png");
    await storage().put("orders/test-p1/sheets/masha-sheet.png", Buffer.from("sheet"), "image/png");

    const character = await db.character.findFirst({ where: { orderId: order.id } });
    await db.character.update({
      where: { id: character!.id },
      data: { sheetKey: "orders/test-p1/sheets/masha-sheet.png" },
    });

    const freshOrder = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { characters: true } });
    const refs = await loadFlow2ImageReferences(freshOrder);
    // With sheetKey, only the sheet is loaded (1 ref), not the photos
    expect(refs).toHaveLength(1);
  });
});

describe("acceptance: cleanup preserves sheet", () => {
  it("photo-cleanup deletes photos but preserves sheetKey", async () => {
    const order = await makeOrderWithStory();
    await storage().put("orders/test-p1/photos/masha/1", Buffer.from("photo"), "image/png");

    const character = await db.character.findFirst({ where: { orderId: order.id } });
    await db.character.update({
      where: { id: character!.id },
      data: { sheetKey: "orders/test-p1/sheets/masha-sheet.png" },
    });
    await storage().put("orders/test-p1/sheets/masha-sheet.png", Buffer.from("sheet"), "image/png");

    const result = await runFlow2PhotoCleanup(order.id);
    expect(result.deletedPhotos).toBe(1);
    expect(result.deletedSheets).toBe(0);

    const updatedChar = await db.character.findFirst({ where: { orderId: order.id } });
    expect(updatedChar?.photoKeys).toEqual([]);
    expect(updatedChar?.sheetKey).toBe("orders/test-p1/sheets/masha-sheet.png");
    expect(updatedChar?.photosDeletedAt).toBeTruthy();

    // Sheet still in storage
    const sheetBuf = await storage().get("orders/test-p1/sheets/masha-sheet.png");
    expect(sheetBuf).toBeTruthy();
  });
});

describe("acceptance: VLM QA single check", () => {
  it("runVlmQa with mock reviewer returns single cost entry", async () => {
    const mockReviewer = {
      review: vi.fn().mockResolvedValue({
        result: { pass: true, issues: [], reason: "all clear" },
        requestId: "vlm-req-1",
        costRub: 0.5,
      }),
    };

    const order = await makeOrderWithStory();
    const result = await runVlmQa(Buffer.from("fake-image"), "B", "test context", {
      reviewer: mockReviewer,
      orderId: order.id,
      revision: 1,
      pageNumber: 1,
    });

    expect(result).toBeTruthy();
    expect(result!.result.pass).toBe(true);
    expect(result!.cost.stage).toBe("B");
    expect(result!.cost.costRub).toBe(0.5);
    expect(mockReviewer.review).toHaveBeenCalledTimes(1);
  });

  it("sanitizeCriticalAreas нормализует рамки лиц от VLM и отбрасывает мусор", async () => {
    const { sanitizeCriticalAreas } = await import("../src/lib/flow2/vlm-qa");
    expect(sanitizeCriticalAreas([
      { x: 0.2, y: 0.3, width: 0.15, height: 0.12 },
      { x: -0.1, y: 0.95, width: 0.2, height: 0.2 },
      { x: 0.5, y: 0.5, width: 0.001, height: 0.3 },
      { x: "bad", y: 0.2, width: 0.1, height: 0.1 },
      null,
    ])).toEqual([
      { x: 0.2, y: 0.3, width: 0.15, height: 0.12 },
      { x: 0, y: 0.95, width: 0.2, height: 1 - 0.95 },
    ]);
    expect(sanitizeCriticalAreas(undefined)).toEqual([]);
  });

  it("annotateSafeZones adds SVG overlays to raw image", async () => {
    const sharp = (await import("sharp")).default;
    const rawImage = await sharp({
      create: {
        width: 100,
        height: 100,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    }).png().toBuffer();

    const panels = [
      { panelId: "p1", safeZone: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 } },
      { panelId: "p2", safeZone: { x: 0.5, y: 0.5, width: 0.3, height: 0.2 } },
    ];

    const annotated = await annotateSafeZones(rawImage, panels);
    expect(annotated).toBeInstanceOf(Buffer);
    expect(annotated.length).toBeGreaterThan(0);
  });
});

describe("acceptance: captcha skip when no secret", () => {
  it("no YANDEX_SMARTCAPTCHA_SECRET → captcha not required", async () => {
    const { isCaptchaRequired } = await import("../src/lib/captcha");
    const origSecret = process.env.YANDEX_SMARTCAPTCHA_SECRET;
    delete process.env.YANDEX_SMARTCAPTCHA_SECRET;

    expect(isCaptchaRequired()).toBe(false);

    if (origSecret === undefined) delete process.env.YANDEX_SMARTCAPTCHA_SECRET;
    else process.env.YANDEX_SMARTCAPTCHA_SECRET = origSecret;
  });

  it("YANDEX_SMARTCAPTCHA_SECRET set → captcha required, empty token fails", async () => {
    const { isCaptchaRequired, validateCaptcha } = await import("../src/lib/captcha");
    const origSecret = process.env.YANDEX_SMARTCAPTCHA_SECRET;
    process.env.YANDEX_SMARTCAPTCHA_SECRET = "test-secret-key";

    expect(isCaptchaRequired()).toBe(true);

    // Without a real token, validation should fail (no network in tests)
    const result = await validateCaptcha(null);
    expect(result.ok).toBe(false);

    if (origSecret === undefined) delete process.env.YANDEX_SMARTCAPTCHA_SECRET;
    else process.env.YANDEX_SMARTCAPTCHA_SECRET = origSecret;
  });
});
