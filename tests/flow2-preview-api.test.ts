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
const previewQuotaIp = "198.51.100.140";
const originalTrustedHeader = process.env.TRUSTED_CLIENT_IP_HEADER;

beforeAll(async () => {
  process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
  ({ db } = await import("../src/lib/db"));
  ({ POST: previewPost, GET: previewGet } = await import("../src/app/api/drafts/[id]/preview/route"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.$executeRaw`DELETE FROM pgboss.job WHERE name = ${"book.cover"} AND data->>${"orderId"} = ${id}`;
    await db.jobOutbox.deleteMany({ where: { payload: { path: ["orderId"], equals: id } } });
    await db.comicRevision.deleteMany({ where: { orderId: id } });
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.previewQuota.deleteMany({ where: { subject: `ip:${previewQuotaIp}` } });
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
  if (originalTrustedHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
  else process.env.TRUSTED_CLIENT_IP_HEADER = originalTrustedHeader;
});

async function makeOrder(overrides: Record<string, unknown> = {}) {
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
      ...overrides,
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
    const req = () => new Request("http://test.local", { method: "POST", headers: { "x-draft-token": order.guestToken, "x-nginx-client-ip": previewQuotaIp } });
    const first = await previewPost(req(), { params: Promise.resolve({ id: order.id }) });
    const second = await previewPost(req(), { params: Promise.resolve({ id: order.id }) });
    expect(first.status).toBe(202);
    expect(second.status).toBe(200);
    const count = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = ${"book.cover"} AND data->>${"orderId"} = ${order.id}`;
    expect(Number(count[0]?.count)).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).previewStep).toBe("cover");
  });

  it("rejects cover generation without photo_processing consent and does not enqueue", async () => {
    const order = await makeOrder({ consents: { create: [] } });
    const response = await previewPost(
      new Request("http://test.local", { method: "POST", headers: { "x-draft-token": order.guestToken } }),
      { params: Promise.resolve({ id: order.id }) },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "photo_processing consent required" });
    const jobs = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = ${"book.cover"} AND data->>${"orderId"} = ${order.id}`;
    expect(Number(jobs[0]?.count)).toBe(0);
  });

  it("returns a real 409 when the story is not ready", async () => {
    const order = await makeOrder();
    await db.order.update({
      where: { id: order.id },
      data: {
        storyJson: {
          flowVersion: 2,
          status: "writing_story",
          attempts: 1,
          revision: 1,
        },
      },
    });

    const response = await previewPost(
      new Request("http://test.local", { method: "POST", headers: { "x-draft-token": order.guestToken } }),
      { params: Promise.resolve({ id: order.id }) },
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "story not ready" });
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
