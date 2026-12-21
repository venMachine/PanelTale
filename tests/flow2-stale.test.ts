import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyDraftPatch } from "../src/lib/draft-patch";
import { runFlow2StoryJob, FakeFlow2StoryProvider } from "../src/lib/flow2";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-flow2-stale-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "flow2-stale-test";
let db: typeof import("../src/lib/db").db;
let generateStory: typeof import("../src/app/api/drafts/[id]/story/generate/route").POST;
const createdOrders: string[] = [];

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ POST: generateStory } = await import("../src/app/api/drafts/[id]/story/generate/route"));
});

afterAll(async () => {
  for (const id of createdOrders) await db.order.delete({ where: { id } }).catch(() => {});
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

async function makeOrder() {
  const order = await db.order.create({
    data: {
      guestToken: `stale-${Date.now()}-${Math.random()}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "superhero",
      productKind: "DIGITAL",
      pageCount: 20,
      storyAnswers: { wishes: "Новая история" },
      characters: { create: [{ position: 0, name: "Старое имя", role: "", description: "Розовые волосы", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
    },
    include: { characters: true, consents: true },
  });
  createdOrders.push(order.id);
  await runFlow2StoryJob(order.id, 1, {
    occasion: order.occasion,
    styleId: order.styleId,
    pageCount: 20,
    locale: "ru",
    heroes: [{ name: "Старое имя", role: "", description: "Розовые волосы" }],
    wishes: "Новая история",
  }, { providers: [new FakeFlow2StoryProvider("gemini-helium")] });
  return order;
}

describe("flow2 story_stale", () => {
  it("готовый сюжет замораживает заказ и запрещает изменение героя", async () => {
    const created = await makeOrder();
    const order = await db.order.findUniqueOrThrow({ where: { id: created.id }, include: { characters: true, consents: true } });
    const response = await applyDraftPatch(order, new Request("http://test.local", { headers: { "x-draft-token": order.guestToken } }), {
      heroes: [{ position: 0, name: "Новое имя", role: "", description: "Розовые волосы" }],
    });
    expect(response.status).toBe(409);
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { characters: true } });
    expect((fresh.storyJson as { status?: string }).status).toBe("story_ready");
    expect(fresh.characters[0]?.name).toBe("Старое имя");
  });

  it("готовый сюжет запрещает повторную генерацию и изменение wishes", async () => {
    const created = await makeOrder();
    const before = await db.order.findUniqueOrThrow({ where: { id: created.id } });
    const response = await generateStory(new Request("http://test.local", { method: "POST", headers: { "content-type": "application/json", "x-draft-token": before.guestToken }, body: JSON.stringify({ wishes: "Другие пожелания" }) }), { params: Promise.resolve({ id: before.id }) });
    expect(response.status).toBe(409);
    const after = await db.order.findUniqueOrThrow({ where: { id: before.id } });
    expect((after.storyJson as { status?: string }).status).toBe("story_ready");
    expect((after.storyAnswers as { wishes?: string }).wishes).toBe("Новая история");
  });

  it("после трёх попыток API не создаёт четвёртую", async () => {
    const order = await makeOrder();
    await db.order.update({
      where: { id: order.id },
      data: {
        storyJson: { flowVersion: 2, status: "story_error", attempts: 3, revision: 3, title: null, logline: null, script: null, scriptHash: null, modelId: null, requestId: null, costRub: null, error: null },
      },
    });
    const response = await generateStory(new Request("http://test.local", { method: "POST", headers: { "content-type": "application/json", "x-draft-token": order.guestToken }, body: JSON.stringify({ wishes: "Ещё одна" }) }), { params: Promise.resolve({ id: order.id }) });
    expect(response.status).toBe(429);
  });
});
