import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { CandidateModelId } from "../src/lib/generation/availability";
import type { FullComicGenerator } from "../src/lib/generation/full-comic";
import { FakeComicScriptWriter } from "../src/lib/generation/fake-script-writer";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-full-comic-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";

let db: typeof import("../src/lib/db").db;
let storage: typeof import("../src/lib/storage").storage;
let runFullComicJob: typeof import("../src/lib/generation/full-comic").runFullComicJob;
let runComicReview: typeof import("../src/lib/generation/review").runComicReview;
const createdOrders: string[] = [];

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ storage } = await import("../src/lib/storage"));
  const fullComic = await import("../src/lib/generation/full-comic");
  runFullComicJob = (orderId, options) => fullComic.runFullComicJob(orderId, { scriptWriter: new FakeComicScriptWriter(), ...options });
  ({ runComicReview } = await import("../src/lib/generation/review"));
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

async function makeOrder(status: "PREVIEW_READY" | "READY" = "PREVIEW_READY") {
  const order = await db.order.create({
    data: {
      guestToken: `full-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status,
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

async function makeReadyOrder() {
  const order = await makeOrder();
  await runFullComicJob(order.id, { availability: availability({ "gpt-image-2.6-sunburst": "available" }), generator: generator(), pageNumbers: [0, 1, 2] });
  return order;
}

function availability(results: Partial<Record<CandidateModelId, "available" | "unavailable" | "unknown">>) {
  const calls: string[] = [];
  return {
    calls,
    check: async (modelId: CandidateModelId) => {
      calls.push(modelId);
      const status = results[modelId] ?? "unknown";
      if (status === "unknown") return { status, reason: `${modelId} timeout` } as const;
      return { status, reason: `${modelId} ${status}` } as const;
    },
  };
}

function generator(failPage?: number) {
  const calls: Array<{ modelId: string; pageNumber: number }> = [];
  return {
    calls,
    generatePage: async ({ profile, pageNumber }: Parameters<FullComicGenerator["generatePage"]>[0]) => {
      const modelId = profile.modelId;
      calls.push({ modelId, pageNumber });
      if (failPage === pageNumber) throw new Error(`failed page ${pageNumber}`);
      return { image: Buffer.from(`${modelId}:${pageNumber}`), costRub: 1, requestId: `request-${pageNumber}` };
    },
  };
}

describe("полный комикс: preflight и одна модель", () => {
  it("GPT доступен: выбран GPT, остальные модели не проверяются", async () => {
    const order = await makeOrder();
    const availabilityChecker = availability({ "gpt-image-2.6-sunburst": "available" });
    const comicGenerator = generator();
    const result = await runFullComicJob(order.id, { availability: availabilityChecker, generator: comicGenerator, pageNumbers: [0, 1, 2] });
    expect(result).toMatchObject({ status: "ready", modelId: "gpt-image-2.6-sunburst" });
    expect(availabilityChecker.calls).toEqual(["gpt-image-2.6-sunburst"]);
    expect(comicGenerator.calls.map((call) => call.modelId)).toEqual(Array(3).fill("gpt-image-2.6-sunburst"));
    const revision = await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(revision.modelId).toBe("gpt-image-2.6-sunburst");
    expect(revision.status).toBe("ready");
    expect(revision.profileJson).toMatchObject({ normalizationVersion: "script-normalize-v2" });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).readyAt).not.toBeNull();
    expect((revision.profileJson as { scriptHash?: string }).scriptHash).toMatch(/^[0-9a-f]{64}$/);
    const generations = await db.generation.findMany({ where: { orderId: order.id } });
    expect(generations.every((generation) => generation.model === "gpt-image-2.6-sunburst")).toBe(true);
  });

  it("GPT недоступен, Flux 3 доступен: весь комикс Flux 3 и pending fallback event", async () => {
    const order = await makeOrder();
    const availabilityChecker = availability({ "gpt-image-2.6-sunburst": "unavailable", "flux-3-image": "available" });
    const comicGenerator = generator();
    await runFullComicJob(order.id, { availability: availabilityChecker, generator: comicGenerator, pageNumbers: [0, 1, 2] });
    expect(availabilityChecker.calls).toEqual(["gpt-image-2.6-sunburst", "flux-3-image"]);
    expect(comicGenerator.calls.every((call) => call.modelId === "flux-3-image")).toBe(true);
    const events = await db.adminEvent.findMany({ where: { orderId: order.id }, orderBy: { id: "asc" } });
    expect(events.map((event) => event.eventType)).toEqual(["primary_model_unavailable", "fallback_model_selected"]);
    expect(events.every((event) => event.deliveryStatus === "pending")).toBe(true);
  });

  it("два первых недоступны: весь комикс Flux 3.1 и второе предупреждение", async () => {
    const order = await makeOrder();
    const availabilityChecker = availability({ "gpt-image-2.6-sunburst": "unavailable", "flux-3-image": "unavailable", "flux-3-1-image": "available" });
    const comicGenerator = generator();
    await runFullComicJob(order.id, { availability: availabilityChecker, generator: comicGenerator, pageNumbers: [0, 1, 2] });
    expect(availabilityChecker.calls).toHaveLength(3);
    expect(comicGenerator.calls.every((call) => call.modelId === "flux-3-1-image")).toBe(true);
    const events = await db.adminEvent.findMany({ where: { orderId: order.id }, orderBy: { id: "asc" } });
    expect(events.map((event) => event.eventType)).toEqual(["primary_model_unavailable", "primary_model_unavailable", "second_fallback_selected"]);
    const fresh = new PrismaClient();
    expect((await fresh.adminEvent.count({ where: { orderId: order.id, deliveryStatus: "pending" } }))).toBe(3);
    await fresh.$disconnect();
  });

  it("все недоступны: ни одной генерации и all_models_unavailable", async () => {
    const order = await makeOrder();
    const availabilityChecker = availability({ "gpt-image-2.6-sunburst": "unavailable", "flux-3-image": "unavailable", "flux-3-1-image": "unavailable" });
    const comicGenerator = generator();
    const result = await runFullComicJob(order.id, { availability: availabilityChecker, generator: comicGenerator, pageNumbers: [0, 1, 2] });
    expect(result.status).toBe("stopped");
    expect(comicGenerator.calls).toHaveLength(0);
    expect(await db.generation.count({ where: { orderId: order.id } })).toBe(0);
    const revision = await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(revision.status).toBe("failed");
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "all_models_unavailable", deliveryStatus: "pending" } })).toBe(1);
  });

  it("unknown/timeout: fallback не вызывается, генерация не начинается", async () => {
    const order = await makeOrder();
    const availabilityChecker = availability({ "gpt-image-2.6-sunburst": "unknown" });
    const comicGenerator = generator();
    const result = await runFullComicJob(order.id, { availability: availabilityChecker, generator: comicGenerator, pageNumbers: [0, 1, 2] });
    expect(result.status).toBe("stopped");
    expect(availabilityChecker.calls).toEqual(["gpt-image-2.6-sunburst"]);
    expect(comicGenerator.calls).toHaveLength(0);
    const revision = await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(revision.status).toBe("unknown");
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "availability_unknown" } })).toBe(1);
  });

  it("planned generation: первый артефакт используется и для preflight, и для обложки, отдельного probe нет", async () => {
    const order = await makeOrder();
    const comicGenerator = generator();
    const result = await runFullComicJob(order.id, { generator: comicGenerator, pageNumbers: [0, 1, 2] });
    expect(result).toMatchObject({ status: "ready", modelId: "gpt-image-2.6-sunburst" });
    expect(comicGenerator.calls).toHaveLength(3);
    expect(comicGenerator.calls.map((call) => call.pageNumber)).toEqual([0, 1, 2]);
    expect(await db.generation.count({ where: { orderId: order.id } })).toBe(3);
  });

  it("ошибка посреди комикса сохраняет страницы и resume идёт с исходной моделью без preflight", async () => {
    const order = await makeOrder();
    const availabilityChecker = availability({ "gpt-image-2.6-sunburst": "available" });
    const scriptWriter = new FakeComicScriptWriter();
    const { AITunnelError } = await import("../src/lib/aitunnel");
    const failedGenerator = {
      generatePage: async (input: Parameters<FullComicGenerator["generatePage"]>[0]) => {
        if (input.pageNumber === 1) throw new AITunnelError("page failed", 503, "provider_unavailable", "request-page-1", false);
        return { image: Buffer.from(`${input.profile.modelId}:${input.pageNumber}`), costRub: 1, requestId: `request-${input.pageNumber}` };
      },
    };
    const interrupted = await runFullComicJob(order.id, { availability: availabilityChecker, generator: failedGenerator, scriptWriter, pageNumbers: [0, 1, 2] });
    expect(interrupted).toMatchObject({ status: "interrupted", modelId: "gpt-image-2.6-sunburst", pageNumber: 1 });
    let revision = await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(revision.lastSuccessPage).toBe(0);
    expect(revision.modelId).toBe("gpt-image-2.6-sunburst");
    expect(revision.errorRequestId).toBe("request-page-1");
    expect(await db.generation.count({ where: { orderId: order.id, status: "SUCCEEDED" } })).toBe(1);
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "generation_interrupted", deliveryStatus: "pending" } })).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("GENERATING");
    const staleReadyAt = new Date("2020-01-01T00:00:00.000Z");
    await db.order.update({ where: { id: order.id }, data: { readyAt: staleReadyAt } });

    process.env.AITUNNEL_IMAGE_MODEL = "flux-3-image";
    const resumeGenerator = generator();
    const resumed = await runFullComicJob(order.id, {
      revision: 1,
      generator: resumeGenerator,
      scriptWriter,
      availability: { check: async () => { throw new Error("preflight must not run on resume"); } },
      pageNumbers: [0, 1, 2],
    });
    expect(resumed).toMatchObject({ status: "ready", modelId: "gpt-image-2.6-sunburst" });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).readyAt?.toISOString()).not.toBe(staleReadyAt.toISOString());
    expect(resumeGenerator.calls.map((call) => call.pageNumber)).toEqual([1, 2]);
    expect(resumeGenerator.calls.every((call) => call.modelId === "gpt-image-2.6-sunburst")).toBe(true);
    expect(scriptWriter.calls).toBe(1);
    revision = await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(revision.status).toBe("ready");
    expect(revision.lastSuccessPage).toBe(2);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    delete process.env.AITUNNEL_IMAGE_MODEL;
  });

  it("сценарий сохраняется до первого image request и недоступен template fallback", async () => {
    const order = await makeOrder();
    let scriptWasStored = false;
    const comicGenerator: FullComicGenerator = {
      generatePage: async ({ pageNumber }) => {
        if (pageNumber === 0) {
          const revision = await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
          scriptWasStored = Boolean((revision.profileJson as { script?: unknown }).script) && revision.status === "running";
        }
        return { image: Buffer.from(`page-${pageNumber}`), costRub: null };
      },
    };
    await runFullComicJob(order.id, { generator: comicGenerator, pageNumbers: [0, 1, 2] });
    expect(scriptWasStored).toBe(true);
  });

  it("ошибка автора останавливает процесс до revision и image provider", async () => {
    const order = await makeOrder();
    const comicGenerator = generator();
    await expect(runFullComicJob(order.id, {
      generator: comicGenerator,
      scriptWriter: { write: async () => { throw new Error("Aion invalid structure"); } },
      pageNumbers: [0, 1, 2],
    })).rejects.toThrow("Aion invalid structure");
    expect(comicGenerator.calls).toHaveLength(0);
    expect(await db.comicRevision.count({ where: { orderId: order.id } })).toBe(0);
    expect(await db.generation.count({ where: { orderId: order.id } })).toBe(0);
  });
});

describe("review после READY", () => {
  it("не запускается при неполном комиксе", async () => {
    const order = await makeOrder();
    let calls = 0;
    const provider = { review: async () => { calls += 1; return { findings: [], uncheckedPages: [] }; } };
    const result = await runComicReview(order.id, 1, { provider });
    expect(result.status).toBe("not_ready");
    expect(calls).toBe(0);
    expect(await db.review.count({ where: { orderId: order.id } })).toBe(0);
  });

  it("production Recraft unsupported: нет фиктивного отчёта, READY сохраняется", async () => {
    const order = await makeReadyOrder();
    const result = await runComicReview(order.id, 1);
    expect(result.status).toBe("unsupported");
    const review = await db.review.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(review.status).toBe("unsupported");
    expect(review.findingsJson).toBeNull();
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "review_failed", deliveryStatus: "pending" } })).toBe(1);
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "review_started" } })).toBe(0);
  });

  it("fake review failure не меняет READY и изображения", async () => {
    const order = await makeReadyOrder();
    const generationCount = await db.generation.count({ where: { orderId: order.id } });
    const result = await runComicReview(order.id, 1, { provider: { review: async () => { throw new Error("review unavailable"); } } });
    expect(result).toMatchObject({ status: "failed" });
    const review = await db.review.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(review.status).toBe("failed");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    expect(await db.generation.count({ where: { orderId: order.id } })).toBe(generationCount);
  });

  it("fake review success сохраняет findings отдельно и не меняет изображения", async () => {
    const order = await makeReadyOrder();
    const originalPage = await db.page.findUniqueOrThrow({ where: { orderId_number: { orderId: order.id, number: 0 } } });
    const originalKey = originalPage.renderKey!;
    const result = await runComicReview(order.id, 1, {
      provider: {
        review: async () => ({
          findings: [{ pageNumber: 1, severity: "warning", category: "continuity", description: "Разная одежда", recommendation: "Проверить страницу вручную" }],
          uncheckedPages: [2],
          requestId: "review-request",
          costRub: 2,
        }),
      },
    });
    expect(result.status).toBe("completed");
    const review = await db.review.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } });
    expect(review.status).toBe("completed");
    expect(review.requestId).toBe("review-request");
    expect(review.uncheckedPagesJson).toEqual([2]);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    expect(await db.adminEvent.count({ where: { orderId: order.id, eventType: "review_completed", deliveryStatus: "pending" } })).toBe(1);
    expect(await db.generation.count({ where: { orderId: order.id } })).toBe(3);
    expect((await storage().get(originalKey))?.toString()).toBe("gpt-image-2.6-sunburst:0");
  });

  it("AITunnel и Telegram не вызываются", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const order = await makeOrder();
    await runFullComicJob(order.id, { availability: availability({ "gpt-image-2.6-sunburst": "available" }), generator: generator(), pageNumbers: [0] });
    const { DisabledTelegramAdapter } = await import("../src/lib/admin-events");
    const telegram = new DisabledTelegramAdapter();
    expect(telegram).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(0);
    vi.unstubAllGlobals();
  });
});
