import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runFlow2StoryJob, FakeFlow2StoryProvider } from "../src/lib/flow2";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-flow2-preview-api-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "flow2-preview-api-test";
let db: typeof import("../src/lib/db").db;
let previewPost: typeof import("../src/app/api/drafts/[id]/preview/route").POST;
let previewGet: typeof import("../src/app/api/drafts/[id]/preview/route").GET;
const createdOrders: string[] = [];

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ POST: previewPost, GET: previewGet } = await import("../src/app/api/drafts/[id]/preview/route"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.$executeRaw`DELETE FROM pgboss.job WHERE name = ${"book.cover"} AND data->>${"orderId"} = ${id}`;
    await db.comicRevision.deleteMany({ where: { orderId: id } });
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

async function makeOrder() {
  const order = await db.order.create({
    data: {
      guestToken: `flow2-preview-${Date.now()}-${Math.random()}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "superhero",
      productKind: "DIGITAL",
      pageCount: 20,
      storyAnswers: { wishes: "История" },
      characters: { create: [{ position: 0, name: "Джесика", role: "", description: "Розовые волосы", photoKeys: [] }] },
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
    heroes: [{ name: "Джесика", role: "", description: "Розовые волосы" }],
    wishes: "История",
  }, { providers: [new FakeFlow2StoryProvider("gemini-helium")] });
  return order;
}

describe("flow2 preview API", () => {
  it("ставит одну cover job и не дублирует её", async () => {
    const order = await makeOrder();
    const req = () => new Request("http://test.local", { method: "POST", headers: { "x-draft-token": order.guestToken } });
    const first = await previewPost(req(), { params: Promise.resolve({ id: order.id }) });
    const second = await previewPost(req(), { params: Promise.resolve({ id: order.id }) });
    expect(first.status).toBe(202);
    expect(second.status).toBe(200);
    const count = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = ${"book.cover"} AND data->>${"orderId"} = ${order.id}`;
    expect(Number(count[0]?.count)).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).previewStep).toBe("cover");
  });

  it("возвращает только обложку без старой pageUrl", async () => {
    const order = await makeOrder();
    await db.order.update({ where: { id: order.id }, data: { previewStep: "ready", previewRevision: 1, previewDisplayRevision: 1 } });
    const response = await previewGet(new Request("http://test.local", { headers: { "x-draft-token": order.guestToken } }), { params: Promise.resolve({ id: order.id }) });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.coverUrl).toContain("/api/files/");
    expect(data.pageUrl).toBeNull();
  });
});
