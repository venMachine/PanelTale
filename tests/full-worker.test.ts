import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { FullComicGenerator } from "../src/lib/generation/full-comic";
import type { FullComicJobData } from "../src/lib/generation/worker-handler";
import { FakeComicScriptWriter } from "../src/lib/generation/fake-script-writer";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-full-worker-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";

let db: typeof import("../src/lib/db").db;
let handleFullComicJob: typeof import("../src/lib/generation/worker-handler").handleFullComicJob;
const createdOrders: string[] = [];

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  const worker = await import("../src/lib/generation/worker-handler");
  handleFullComicJob = (jobData, dependencies) => worker.handleFullComicJob(jobData, { scriptWriter: new FakeComicScriptWriter(), ...dependencies });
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
      guestToken: `worker-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "PREVIEW_READY",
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

function availability() {
  const calls: string[] = [];
  return {
    calls,
    check: async (modelId: "gpt-image-2.6-sunburst" | "flux-3-image" | "flux-3-1-image") => {
      calls.push(modelId);
      return { status: "available" as const };
    },
  };
}

function generator(failPage?: number) {
  const calls: Array<{ modelId: string; pageNumber: number }> = [];
  return {
    calls,
    generatePage: async ({ profile, pageNumber }: Parameters<FullComicGenerator["generatePage"]>[0]) => {
      calls.push({ modelId: profile.modelId, pageNumber });
      if (pageNumber === failPage) {
        const { AITunnelError } = await import("../src/lib/aitunnel");
        throw new AITunnelError("worker interrupted", 503, "provider_unavailable", `request-${pageNumber}`, false);
      }
      return { image: await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 20, g: 20, b: 30, alpha: 1 } } }).png().toBuffer(), costRub: 1, requestId: `request-${pageNumber}` };
    },
  };
}

function data(orderId: string, mode: FullComicJobData["mode"] = "start"): FullComicJobData {
  return { orderId, mode };
}

describe("production full-comic worker handler", () => {
  it("success и повторная доставка: полный комикс и один review без дублей", async () => {
    const order = await makeOrder();
    const availabilityChecker = availability();
    const comicGenerator = generator();
    const result = await handleFullComicJob(data(order.id), { availability: availabilityChecker, generator: comicGenerator });
    expect(result).toMatchObject({ status: "ready", modelId: "gpt-image-2.6-sunburst" });
    expect(availabilityChecker.calls).toEqual(["gpt-image-2.6-sunburst"]);
    expect(comicGenerator.calls.map((call) => call.pageNumber)).toEqual([0, 1, 2]);
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(3);
    expect(await db.generation.count({ where: { orderId: order.id } })).toBe(3);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    const review = await db.review.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(review.status).toBe("unsupported");
    expect(review.findingsJson).toBeNull();
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "review_failed" } })).toBe(1);
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: { in: ["review_started", "review_completed"] } } })).toBe(0);

    const repeated = await handleFullComicJob(data(order.id), { availability: availabilityChecker, generator: comicGenerator });
    expect(repeated.status).toBe("already_complete");
    expect("review" in repeated && repeated.review?.status).toBe("already_reviewed");
    expect(comicGenerator.calls).toHaveLength(3);
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "review_failed" } })).toBe(1);
  });

  it("interrupted и явный resume: GENERATING, первая отсутствующая страница и один review", async () => {
    const order = await makeOrder();
    const availabilityChecker = availability();
    const failedGenerator = generator(2);
    const interrupted = await handleFullComicJob(data(order.id), { availability: availabilityChecker, generator: failedGenerator });
    expect(interrupted).toMatchObject({ status: "interrupted", pageNumber: 2 });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("GENERATING");
    const revision = await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(revision.lastSuccessPage).toBe(1);
    expect(revision.errorRequestId).toBe("request-2");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).pdfKey).toBeNull();
    expect(await db.review.count({ where: { orderId: order.id } })).toBe(0);
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: { in: ["review_started", "review_completed", "review_failed"] } } })).toBe(0);
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "generation_interrupted" } })).toBe(1);

    const resumeGenerator = generator();
    const resumed = await handleFullComicJob({ ...data(order.id, "resume"), revision: 1 }, {
      availability: { check: async () => { throw new Error("preflight must not run"); } },
      generator: resumeGenerator,
    });
    expect(resumed.status).toBe("ready");
    expect(resumeGenerator.calls.map((call) => call.pageNumber)).toEqual([2]);
    expect(resumeGenerator.calls.every((call) => call.modelId === "gpt-image-2.6-sunburst")).toBe(true);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(3);
    expect(await db.generation.count({ where: { orderId: order.id } })).toBe(3);
    expect(await db.review.count({ where: { orderId: order.id } })).toBe(1);
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "review_failed" } })).toBe(1);
  });

  it("параллельная доставка не создаёт дубли страниц, Generation и review", async () => {
    const order = await makeOrder();
    const comicGenerator = generator();
    const [first, second] = await Promise.all([
      handleFullComicJob(data(order.id), { availability: availability(), generator: comicGenerator }),
      handleFullComicJob(data(order.id), { availability: availability(), generator: comicGenerator }),
    ]);
    expect([first.status, second.status]).toContain("already_running");
    expect([first.status, second.status]).toContain("ready");
    expect(comicGenerator.calls).toHaveLength(3);
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(3);
    expect(await db.generation.count({ where: { orderId: order.id } })).toBe(3);
    expect(await db.review.count({ where: { orderId: order.id } })).toBe(1);
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "review_failed" } })).toBe(1);
  });

  it("typesetting_failed запрещает READY и review, повторная вёрстка не вызывает автора и image provider", async () => {
    const order = await makeOrder();
    const comicGenerator = generator();
    const { TypesettingError } = await import("../src/lib/generation/typesetting");
    await expect(handleFullComicJob(data(order.id), {
      availability: availability(),
      generator: comicGenerator,
      typeset: async () => { throw new TypesettingError("glyph overflow"); },
    })).rejects.toThrow("glyph overflow");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PREVIEW_READY");
    expect((await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } })).status).toBe("typesetting_failed");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).pdfKey).toBeNull();
    expect(await db.review.count({ where: { orderId: order.id } })).toBe(0);
    expect(comicGenerator.calls).toHaveLength(3);

    const resumed = await handleFullComicJob(data(order.id), { availability: availability(), generator: comicGenerator });
    expect(resumed.status).toBe("ready");
    expect(comicGenerator.calls).toHaveLength(3);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    expect(await db.review.count({ where: { orderId: order.id } })).toBe(1);
  });

  it("skipReview оставляет READY без production review", async () => {
    const order = await makeOrder();
    const result = await handleFullComicJob(data(order.id), { availability: availability(), generator: generator(), skipReview: true });
    expect(result.status).toBe("ready");
    expect("review" in result && result.review?.status).toBe("skipped");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    expect(await db.review.count({ where: { orderId: order.id } })).toBe(0);
  });

  it("fake provider не вызывает AITunnel и Telegram", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const order = await makeOrder();
    await handleFullComicJob(data(order.id), { availability: availability(), generator: generator() });
    expect(fetchMock).toHaveBeenCalledTimes(0);
    vi.unstubAllGlobals();
  });
});
