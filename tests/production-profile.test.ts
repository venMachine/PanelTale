import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ProductionProfile } from "../src/lib/generation/profile";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-production-profile-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";
process.env.AITUNNEL_API_KEY = "test-key";
process.env.AITUNNEL_BASE_URL = "http://test.local";
process.env.AITUNNEL_FALLBACK_BASE_URL = "http://fallback.local";

let db: typeof import("../src/lib/db").db;
let storage: typeof import("../src/lib/storage").storage;
let runPreviewJob: typeof import("../src/lib/generation/preview-job").runPreviewJob;
let previewKeys: typeof import("../src/lib/generation/preview-job").previewKeys;
const createdOrders: string[] = [];

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ storage } = await import("../src/lib/storage"));
  ({ runPreviewJob, previewKeys } = await import("../src/lib/generation/preview-job"));
});

afterEach(() => {
  delete process.env.GENERATION_PROVIDER;
  delete process.env.AITUNNEL_LIVE;
  vi.unstubAllGlobals();
});

afterAll(async () => {
  for (const id of createdOrders) await db.order.delete({ where: { id } }).catch(() => {});
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

async function makeOrder() {
  const order = await db.order.create({
    data: {
      guestToken: `profile-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "PREVIEW_READY",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 100,
      previewStep: "ready",
      previewRevision: 1,
      storyAnswers: { meeting: "В кофейне", likes: "Горы" },
      characters: { create: [{ position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
    },
    include: { characters: true, consents: true },
  });
  createdOrders.push(order.id);
  return order;
}

async function seedOldPreview(orderId: string) {
  const keys = previewKeys(orderId, 1);
  await storage().put(keys.cover, Buffer.from("old-test-cover"), "image/png");
  await storage().put(keys.pageOne, Buffer.from("old-test-page"), "image/png");
  await db.page.createMany({
    data: [
      { orderId, number: 0, layoutId: "free-preview", locked: false, renderKey: keys.cover },
      { orderId, number: 1, layoutId: "free-preview", locked: false, renderKey: keys.pageOne },
    ],
  });
  return keys;
}

async function profile(id = "gpt-image-2.6-sunburst") {
  const { createProductionProfile } = await import("../src/lib/generation/profile");
  return createProductionProfile({ modelId: id, resolution: "2K", aspectRatio: "2:3", extra: { n: 1 } });
}

function providerWithProfile(profile: ProductionProfile, failPage = false) {
  const calls = { cover: 0, page: 0 };
  return {
    calls,
    provider: {
      profile,
      async generateCover() {
        calls.cover += 1;
        return { image: Buffer.from("new-cover"), costRub: 1, requestId: "cover-request" };
      },
      async generatePageOne() {
        calls.page += 1;
        if (failPage) throw new Error("page failed");
        return { image: Buffer.from("new-page"), costRub: 1, requestId: "page-request" };
      },
    },
  };
}

describe("production profile", () => {
  it("точный ID и параметры сохраняются в обеих generation revision", async () => {
    const order = await makeOrder();
    const productionProfile = await profile();
    const { provider } = providerWithProfile(productionProfile);
    const { revision } = await runPreviewJob(order.id, { provider });
    expect(revision).toBe(2);
    const generations = await db.generation.findMany({ where: { orderId: order.id }, orderBy: { kind: "asc" } });
    expect(generations).toHaveLength(2);
    for (const generation of generations) {
      expect(generation.model).toBe("gpt-image-2.6-sunburst");
      const meta = generation.requestMeta as Record<string, unknown>;
      expect(meta.profile).toMatchObject({ modelId: "gpt-image-2.6-sunburst", resolution: "2K", aspectRatio: "2:3", fallbackModelIds: [] });
    }
    const { inheritProductionProfile } = await import("../src/lib/generation/profile");
    const inherited = inheritProductionProfile((generations[0]!.requestMeta as Record<string, unknown>).profile, await profile("flux-3-image"));
    expect(inherited.modelId).toBe("gpt-image-2.6-sunburst");
    expect(inherited.fallbackModelIds).toEqual([]);
  });

  it("alias/latest отклоняются, fallback запрещён, digital profile не уходит в print", async () => {
    const { createProductionProfile, assertProfileForProduct } = await import("../src/lib/generation/profile");
    for (const alias of ["latest", "auto", "automatic", "default", "*"]) {
      expect(() => createProductionProfile({ modelId: alias })).toThrow("Exact production model ID");
    }
    const digitalProfile = await profile();
    expect(() => assertProfileForProduct(digitalProfile, "PRINT")).toThrow("Digital profile is not approved for print");
  });

  it("ошибка доступности не вызывает повтор или fallback и не выдаёт готово", async () => {
    const order = await makeOrder();
    const oldKeys = await seedOldPreview(order.id);
    const { AITunnelError } = await import("../src/lib/aitunnel");
    let calls = 0;
    const provider = {
      profile: await profile(),
      async generateCover() {
        calls += 1;
        throw new AITunnelError("model unavailable", 503, "model_unavailable", "request-unavailable", false);
      },
      async generatePageOne() {
        throw new Error("must not run");
      },
    };
    await expect(runPreviewJob(order.id, { provider })).rejects.toThrow("model unavailable");
    expect(calls).toBe(1);
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { pages: true } });
    expect(fresh.previewStep).toBe("error");
    expect(fresh.status).toBe("PREVIEW_QUEUED");
    expect(fresh.previewRevision).toBe(1);
    expect(fresh.pages.map((page) => page.renderKey)).toEqual([oldKeys.cover, oldKeys.pageOne]);
    expect(await storage().get(oldKeys.cover)).not.toBeNull();
    const failed = await db.generation.findFirstOrThrow({ where: { orderId: order.id, status: "FAILED" } });
    expect(failed.requestMeta).toMatchObject({ errorCode: "MODEL_UNAVAILABLE", partialResult: false, requestId: "request-unavailable" });
    expect(failed.attempts).toBe(0);
  });

  it("частичный результат сохраняется, старый TEST PREVIEW и revision остаются", async () => {
    const order = await makeOrder();
    const oldKeys = await seedOldPreview(order.id);
    const productionProfile = await profile();
    const { provider } = providerWithProfile(productionProfile, true);
    await expect(runPreviewJob(order.id, { provider })).rejects.toThrow("page failed");
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { pages: true } });
    expect(fresh.previewStep).toBe("error");
    expect(fresh.status).toBe("PREVIEW_QUEUED");
    expect(fresh.previewRevision).toBe(1);
    expect(fresh.pages.map((page) => page.renderKey)).toEqual([oldKeys.cover, oldKeys.pageOne]);
    expect(await storage().get(oldKeys.cover)).not.toBeNull();
    expect(await storage().get(previewKeys(order.id, 2).cover)).not.toBeNull();
    const failed = await db.generation.findFirstOrThrow({ where: { orderId: order.id, status: "FAILED" } });
    expect(failed.requestMeta).toMatchObject({ errorCode: "PARTIAL_RESULT", partialResult: true });
  });

  it("различает типы ошибок production-контура", async () => {
    const { AITunnelError } = await import("../src/lib/aitunnel");
    const { classifyGenerationError } = await import("../src/lib/generation/errors");
    expect(classifyGenerationError(new AITunnelError("down", 503, "model_unavailable", undefined, false))).toBe("MODEL_UNAVAILABLE");
    expect(classifyGenerationError(new DOMException("timeout", "AbortError"))).toBe("TIMEOUT");
    expect(classifyGenerationError(new AITunnelError("http", 500, undefined, undefined, false))).toBe("HTTP_ERROR");
    expect(classifyGenerationError(new AITunnelError("provider", 400, "provider_error", undefined, false))).toBe("PROVIDER_ERROR");
    expect(classifyGenerationError(new AITunnelError("empty", 200, "no_image", undefined, false))).toBe("INVALID_RESPONSE");
    expect(classifyGenerationError(new AITunnelError("broken", 200, "invalid_image", undefined, false))).toBe("CORRUPT_IMAGE");
    expect(classifyGenerationError(new AITunnelError("params", 400, "unsupported_parameter", undefined, false))).toBe("UNSUPPORTED_PARAMETERS");
    expect(classifyGenerationError(new Error("partial"), true)).toBe("PARTIAL_RESULT");
  });

  it("real provider требует оба шлюза и явный серверный запуск", async () => {
    process.env.GENERATION_PROVIDER = "aitunnel";
    const { getPreviewProvider } = await import("../src/lib/generation/provider");
    expect(() => getPreviewProvider({ explicitStart: true })).toThrow("AITUNNEL_LIVE");
    process.env.AITUNNEL_LIVE = "1";
    expect(() => getPreviewProvider()).toThrow("Explicit server start");
    const provider = getPreviewProvider({ explicitStart: true, profile: await profile() });
    expect(provider.profile?.modelId).toBe("gpt-image-2.6-sunburst");
  });

  it("generateImageOnce делает ровно один запрос даже при сетевой ошибке", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new DOMException("timeout", "AbortError"));
    vi.stubGlobal("fetch", fetchMock);
    const { generateImageOnce } = await import("../src/lib/aitunnel");
    await expect(generateImageOnce({ model: "gpt-image-2.6-sunburst", prompt: "test" })).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
