import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

let db: typeof import("../src/lib/db").db;
let PATCH_DRAFT: typeof import("../src/app/api/drafts/[id]/route").PATCH;
let DELETE_DRAFT: typeof import("../src/app/api/drafts/[id]/route").DELETE;
let POST_GENERATE: typeof import("../src/app/api/drafts/[id]/story/generate/route").POST;
const createdOrderIds: string[] = [];

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ PATCH: PATCH_DRAFT, DELETE: DELETE_DRAFT } = await import("../src/app/api/drafts/[id]/route"));
  ({ POST: POST_GENERATE } = await import("../src/app/api/drafts/[id]/story/generate/route"));
});

afterAll(async () => {
  for (const id of createdOrderIds) {
    await db.jobOutbox.deleteMany({ where: { payload: { path: ["orderId"], equals: id } } }).catch(() => {});
    await db.retentionDeletion.deleteMany({ where: { key: { startsWith: `orders/${id}/` } } }).catch(() => {});
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
});

describe("T-11 active story edit lock", () => {
  it("rejects hero and style edits while queued or writing_story", async () => {
    for (const storyStatus of ["queued", "writing_story"] as const) {
      const suffix = `${Date.now()}-${storyStatus}`;
      const order = await db.order.create({
        data: {
          guestToken: `t11-${suffix}`,
          status: "DRAFT",
          locale: "ru",
          dialogLocale: "ru",
          occasion: "birthday",
          styleId: "manga",
          productKind: "DIGITAL",
          pageCount: 100,
          storyAnswers: { meeting: "В кофейне", wishes: "Исходные пожелания" },
          storyJson: {
            flowVersion: 2,
            status: storyStatus,
            attempts: 1,
            revision: 1,
            title: null,
            logline: null,
            scenes: null,
            error: null,
            modelId: null,
            jobId: `job-${suffix}`,
            startedAt: new Date().toISOString(),
            finishedAt: null,
            staleReason: null,
          },
          characters: { create: [{ position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] }] },
          consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
        },
      });
      createdOrderIds.push(order.id);

      const response = await PATCH_DRAFT(new Request(`http://test.local/api/drafts/${order.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-draft-token": order.guestToken! },
        body: JSON.stringify({
          styleId: "webtoon",
          heroes: [{ position: 0, name: "Изменено", role: "Изменено", description: "Изменено" }],
        }),
      }), { params: Promise.resolve({ id: order.id }) });

      expect(response.status).toBe(409);
      const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { characters: true } });
      expect(fresh.styleId).toBe("manga");
      expect(fresh.characters[0]!.name).toBe("Маша");
    }
  });

  it("keeps active generation idempotent without overwriting wishes", async () => {
    const order = await db.order.create({
      data: {
        guestToken: `t11-active-${Date.now()}`,
        status: "DRAFT",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 100,
        storyAnswers: { wishes: "Исходные пожелания" },
        storyJson: { flowVersion: 2, status: "queued", attempts: 0, revision: 3 },
        characters: { create: [{ position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] }] },
        consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
      },
    });
    createdOrderIds.push(order.id);

    const response = await POST_GENERATE(new Request(`http://test.local/api/drafts/${order.id}/story/generate`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-draft-token": order.guestToken! },
      body: JSON.stringify({ wishes: "Не сохранять поверх активного запуска" }),
    }), { params: Promise.resolve({ id: order.id }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "queued", revision: 3 });
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.storyAnswers).toMatchObject({ wishes: "Исходные пожелания" });
  });

  it("rechecks story state under lock when generation starts during DELETE", async () => {
    const order = await db.order.create({
      data: {
        guestToken: `t11-delete-race-${Date.now()}`,
        status: "DRAFT",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 100,
        storyAnswers: { meeting: "В кофейне", likes: "Горы", wishes: "Исходные пожелания" },
        characters: { create: [{ position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] }] },
        consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
      },
    });
    createdOrderIds.push(order.id);
    const previousLimit = process.env.STORY_QUOTA_IP_PER_MONTH;
    process.env.STORY_QUOTA_IP_PER_MONTH = "1000";
    const originalTransaction = db.$transaction.bind(db);
    let markEntered!: () => void;
    let releaseTransaction!: () => void;
    const entered = new Promise<void>((resolve) => { markEntered = resolve; });
    const gate = new Promise<void>((resolve) => { releaseTransaction = resolve; });
    const transaction = vi.spyOn(db, "$transaction").mockImplementationOnce((async (callback: unknown) => {
      markEntered();
      await gate;
      return originalTransaction(callback as never);
    }) as never);

    try {
      const deleting = DELETE_DRAFT(new Request(`http://test.local/api/drafts/${order.id}`, {
        method: "DELETE",
        headers: { "x-draft-token": order.guestToken! },
      }), { params: Promise.resolve({ id: order.id }) });
      await entered;
      let generated: Response;
      try {
        generated = await POST_GENERATE(new Request(`http://test.local/api/drafts/${order.id}/story/generate`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-draft-token": order.guestToken! },
          body: JSON.stringify({ wishes: "Запуск во время удаления" }),
        }), { params: Promise.resolve({ id: order.id }) });
      } finally {
        releaseTransaction();
      }
      const deleted = await deleting;
      expect(generated.status).toBe(202);
      expect(deleted.status).toBe(409);
      const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(fresh.storyJson).toMatchObject({ status: "queued" });
      expect(await db.jobOutbox.count({ where: { payload: { path: ["orderId"], equals: order.id } } })).toBe(1);
    } finally {
      releaseTransaction();
      transaction.mockRestore();
      if (previousLimit === undefined) delete process.env.STORY_QUOTA_IP_PER_MONTH;
      else process.env.STORY_QUOTA_IP_PER_MONTH = previousLimit;
    }
  });
});
