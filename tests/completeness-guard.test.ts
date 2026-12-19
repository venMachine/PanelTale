import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FullComicGenerator } from "../src/lib/generation/full-comic";
import { FakeComicScriptWriter } from "../src/lib/generation/fake-script-writer";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-completeness-guard-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";

let db: typeof import("../src/lib/db").db;
let storage: typeof import("../src/lib/storage").storage;
let runFullComicJob: typeof import("../src/lib/generation/full-comic").runFullComicJob;
let runComicReview: typeof import("../src/lib/generation/review").runComicReview;
let assertComicRevisionComplete: typeof import("../src/lib/generation/completeness").assertComicRevisionComplete;
const createdOrders: string[] = [];

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ storage } = await import("../src/lib/storage"));
  ({ runFullComicJob } = await import("../src/lib/generation/full-comic"));
  ({ runComicReview } = await import("../src/lib/generation/review"));
  ({ assertComicRevisionComplete } = await import("../src/lib/generation/completeness"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.adminEvent.deleteMany({ where: { orderId: id } });
    await db.review.deleteMany({ where: { orderId: id } });
    await db.comicRevision.deleteMany({ where: { orderId: id } });
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

async function makeOrder() {
  const order = await db.order.create({
    data: {
      guestToken: `guard-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "READY",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 2,
      storyAnswers: { meeting: "В кофейне", likes: "Горы" },
      characters: { create: [{ position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
    },
  });
  createdOrders.push(order.id);
  return order;
}

async function seedRevision(orderId: string, pageNumbers: number[], options: { metaRevision?: number; modelId?: string } = {}) {
  const revision = 1;
  const modelId = options.modelId ?? "gpt-image-2.6-sunburst";
  await db.comicRevision.create({
    data: {
      orderId,
      revision,
      modelId: "gpt-image-2.6-sunburst",
      status: "running",
      profileJson: { version: 1, modelId: "gpt-image-2.6-sunburst", resolution: "2K", aspectRatio: "2:3", fallbackModelIds: [] },
    },
  });
  for (const pageNumber of pageNumbers) {
    const key = `orders/${orderId}/full/r${revision}/page-${pageNumber}.png`;
    await storage().put(key, Buffer.from(`page-${pageNumber}`), "image/png");
    await db.page.create({ data: { orderId, number: pageNumber, layoutId: "full-comic", locked: false, renderKey: key } });
    await db.generation.create({
      data: {
        orderId,
        kind: pageNumber === 0 ? "COVER" : "PANEL",
        model: modelId,
        status: "SUCCEEDED",
        requestMeta: { revision: options.metaRevision ?? revision, pageNumber, profile: { modelId: "gpt-image-2.6-sunburst" } },
      },
    });
  }
}

describe("interrupted и completeness guard", () => {
  it("interrupted не даёт READY, PDF и review, успешные страницы сохраняются", async () => {
    const order = await makeOrder();
    const { AITunnelError } = await import("../src/lib/aitunnel");
    const generator: FullComicGenerator = {
      generatePage: async ({ pageNumber }) => {
        if (pageNumber === 1) throw new AITunnelError("interrupted", 503, "provider_unavailable", "request-interrupted", false);
        return { image: Buffer.from(`page-${pageNumber}`), costRub: 1, requestId: `request-${pageNumber}` };
      },
    };
    const result = await runFullComicJob(order.id, {
      availability: { check: async () => ({ status: "available" }) },
      generator,
      scriptWriter: new FakeComicScriptWriter(),
      pageNumbers: [0, 1, 2],
    });
    expect(result).toMatchObject({ status: "interrupted", pageNumber: 1 });
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.status).toBe("GENERATING");
    expect(fresh.status).not.toBe("READY");
    expect(fresh.pdfKey).toBeNull();
    const revision = await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(revision.status).toBe("interrupted");
    expect(revision.lastSuccessPage).toBe(0);
    expect(revision.errorRequestId).toBe("request-interrupted");
    expect(revision.errorReason).toContain("interrupted");
    expect(await storage().get(`orders/${order.id}/full/r1/page-0.png`)).not.toBeNull();
    expect((await runComicReview(order.id, 1)).status).toBe("not_ready");
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: { in: ["review_started", "review_completed", "review_failed"] } } })).toBe(0);
  });

  it("отклоняет отсутствие обложки и пропущенную страницу", async () => {
    const noCover = await makeOrder();
    await seedRevision(noCover.id, [1, 2]);
    await expect(assertComicRevisionComplete(noCover.id, 1)).rejects.toMatchObject({ code: "missing_cover", pageNumber: 0 });

    const missingPage = await makeOrder();
    await seedRevision(missingPage.id, [0, 2]);
    await expect(assertComicRevisionComplete(missingPage.id, 1)).rejects.toMatchObject({ code: "missing_page", pageNumber: 1 });
  });

  it("отклоняет дубли номеров, другую revision и другую модель", async () => {
    const duplicate = await makeOrder();
    await seedRevision(duplicate.id, [0, 1, 2]);
    const findMany = vi.spyOn(db.page, "findMany").mockResolvedValue([{ number: 0 }, { number: 0 }] as never);
    await expect(assertComicRevisionComplete(duplicate.id, 1)).rejects.toMatchObject({ code: "duplicate_page" });
    findMany.mockRestore();

    const wrongRevision = await makeOrder();
    await seedRevision(wrongRevision.id, [0, 1, 2], { metaRevision: 2 });
    await expect(assertComicRevisionComplete(wrongRevision.id, 1)).rejects.toMatchObject({ code: "wrong_revision" });

    const wrongModel = await makeOrder();
    await seedRevision(wrongModel.id, [0, 1, 2], { modelId: "flux-3-image" });
    await expect(assertComicRevisionComplete(wrongModel.id, 1)).rejects.toMatchObject({ code: "wrong_model" });
  });

  it("runComicReview сам отклоняет неполную revision даже при READY без review events", async () => {
    const order = await makeOrder();
    await seedRevision(order.id, [0, 2]);
    let providerCalls = 0;
    const result = await runComicReview(order.id, 1, { provider: { review: async () => { providerCalls += 1; return { findings: [], uncheckedPages: [] }; } } });
    expect(result).toMatchObject({ status: "incomplete" });
    expect(providerCalls).toBe(0);
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: { in: ["review_started", "review_completed", "review_failed"] } } })).toBe(0);
  });

  it("production-шлюзы блокируют неправильный real provider и точный flux ID не меняется", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { AitunnelFullComicGenerator } = await import("../src/lib/generation/full-provider");
    process.env.GENERATION_PROVIDER = "test";
    process.env.AITUNNEL_LIVE = "1";
    expect(() => new AitunnelFullComicGenerator({ explicitStart: true })).toThrow("GENERATION_PROVIDER");
    process.env.GENERATION_PROVIDER = "aitunnel";
    delete process.env.AITUNNEL_LIVE;
    expect(() => new AitunnelFullComicGenerator({ explicitStart: true })).toThrow("AITUNNEL_LIVE");
    process.env.AITUNNEL_LIVE = "1";
    expect(() => new AitunnelFullComicGenerator()).toThrow("Explicit server start");
    expect(fetchMock).toHaveBeenCalledTimes(0);
    delete process.env.GENERATION_PROVIDER;
    delete process.env.AITUNNEL_LIVE;
    vi.unstubAllGlobals();

    const { MODEL_CANDIDATES } = await import("../src/lib/generation/availability");
    expect(MODEL_CANDIDATES).toContain("flux-3-1-image");
    expect(MODEL_CANDIDATES).not.toContain("flux--1-image");
  });
});
