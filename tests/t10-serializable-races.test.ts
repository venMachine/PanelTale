import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/job-outbox", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/job-outbox")>();
  return { ...actual, dispatchJobOutbox: vi.fn().mockResolvedValue({ status: "skipped" }) };
});

const originalEnv = {
  AUTH_SECRET: process.env.AUTH_SECRET,
  TRUSTED_CLIENT_IP_HEADER: process.env.TRUSTED_CLIENT_IP_HEADER,
  YANDEX_SMARTCAPTCHA_SECRET: process.env.YANDEX_SMARTCAPTCHA_SECRET,
  STORY_QUOTA_IP_PER_MONTH: process.env.STORY_QUOTA_IP_PER_MONTH,
  STORY_QUOTA_USER_PER_MONTH: process.env.STORY_QUOTA_USER_PER_MONTH,
  PREVIEW_QUOTA_IP_PER_MONTH: process.env.PREVIEW_QUOTA_IP_PER_MONTH,
  PREVIEW_QUOTA_USER_PER_MONTH: process.env.PREVIEW_QUOTA_USER_PER_MONTH,
};
process.env.AUTH_SECRET = "t10-serializable-race-test";

let db: typeof import("../src/lib/db").db;
let storyPost: typeof import("../src/app/api/drafts/[id]/story/generate/route").POST;
let previewPost: typeof import("../src/app/api/drafts/[id]/preview/route").POST;
let patchDraft: typeof import("../src/app/api/drafts/[id]/route").PATCH;
let deleteDraft: typeof import("../src/app/api/drafts/[id]/route").DELETE;
let claimPost: typeof import("../src/app/api/account/claim/route").POST;
let csrfForSession: typeof import("../src/lib/auth").csrfForSession;
const createdOrders: string[] = [];
const createdUsers: string[] = [];
const quotaSubjects = new Set<string>();

function restoreEnv(name: keyof typeof originalEnv) {
  const value = originalEnv[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

beforeAll(async () => {
  process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
  delete process.env.YANDEX_SMARTCAPTCHA_SECRET;
  ({ db } = await import("../src/lib/db"));
  ({ POST: storyPost } = await import("../src/app/api/drafts/[id]/story/generate/route"));
  ({ POST: previewPost } = await import("../src/app/api/drafts/[id]/preview/route"));
  ({ PATCH: patchDraft, DELETE: deleteDraft } = await import("../src/app/api/drafts/[id]/route"));
  ({ POST: claimPost } = await import("../src/app/api/account/claim/route"));
  ({ csrfForSession } = await import("../src/lib/auth"));
});

beforeEach(() => {
  process.env.STORY_QUOTA_IP_PER_MONTH = "100";
  process.env.STORY_QUOTA_USER_PER_MONTH = "100";
  process.env.PREVIEW_QUOTA_IP_PER_MONTH = "100";
  process.env.PREVIEW_QUOTA_USER_PER_MONTH = "100";
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.$executeRaw`DELETE FROM pgboss.job WHERE data->>${"orderId"} = ${id}`.catch(() => {});
    await db.jobOutbox.deleteMany({ where: { payload: { path: ["orderId"], equals: id } } });
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  const subjects = [...quotaSubjects];
  if (subjects.length > 0) {
    await db.storyQuota.deleteMany({ where: { subject: { in: subjects } } });
    await db.previewQuota.deleteMany({ where: { subject: { in: subjects } } });
  }
  for (const id of createdUsers) await db.user.delete({ where: { id } }).catch(() => {});
  await db.$disconnect();
  for (const name of Object.keys(originalEnv) as Array<keyof typeof originalEnv>) restoreEnv(name);
});

async function makeOrder(storyReady = false) {
  const order = await db.order.create({
    data: {
      guestToken: `t10-race-${Date.now()}-${Math.random()}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 50,
      storyAnswers: { wishes: "old wishes", meeting: "original meeting" },
      previewStep: "not_started",
      storyJson: storyReady
        ? { flowVersion: 2, status: "story_ready", attempts: 1, revision: 1, scriptHash: "t10-race-script" }
        : undefined,
      characters: { create: [{ position: 0, name: "Маша", role: "", description: "Рыжая", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
    },
  });
  createdOrders.push(order.id);
  return order;
}

function storyRequest(order: { id: string; guestToken: string }, ip: string) {
  quotaSubjects.add(`ip:${ip}`);
  return new Request(`http://test.local/api/drafts/${order.id}/story/generate`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-draft-token": order.guestToken,
      "x-nginx-client-ip": ip,
    },
    body: JSON.stringify({ wishes: "new wishes" }),
  });
}

function previewRequest(order: { id: string; guestToken: string }, ip: string) {
  quotaSubjects.add(`ip:${ip}`);
  return new Request(`http://test.local/api/drafts/${order.id}/preview`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-draft-token": order.guestToken,
      "x-nginx-client-ip": ip,
    },
    body: JSON.stringify({}),
  });
}

async function claimRequest(order: { id: string; guestToken: string }) {
  const user = await db.user.create({
    data: { email: `t10-race-${randomBytes(8).toString("hex")}@example.test` },
  });
  createdUsers.push(user.id);
  quotaSubjects.add(`user:${user.id}`);
  const sessionToken = randomBytes(32).toString("hex");
  await db.session.create({
    data: {
      tokenHash: createHash("sha256").update(sessionToken).digest("hex"),
      userId: user.id,
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  return new Request("http://test.local/api/account/claim", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: `pt_session=${sessionToken}`,
      "x-pt-csrf": csrfForSession(sessionToken),
    },
    body: JSON.stringify({ draftId: order.id, guestToken: order.guestToken }),
  });
}

/** Pause the real transaction after its fresh order/character/consent read. */
async function afterFreshRead<T>(operation: () => Promise<T>, mutate: () => Promise<unknown>): Promise<T> {
  let markFreshRead!: () => void;
  let releaseFreshRead!: () => void;
  const freshRead = new Promise<void>((resolve) => { markFreshRead = resolve; });
  const gate = new Promise<void>((resolve) => { releaseFreshRead = resolve; });
  const originalTransaction = db.$transaction;
  let shouldPause = true;
  const transactionSpy = vi.spyOn(db, "$transaction").mockImplementation((async (
    callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
    options?: { isolationLevel: Prisma.TransactionIsolationLevel },
  ) => {
    return Reflect.apply(originalTransaction, db, [async (tx: Prisma.TransactionClient) => {
      if (shouldPause) {
        shouldPause = false;
        const originalFind = tx.order.findUniqueOrThrow.bind(tx.order);
        vi.spyOn(tx.order, "findUniqueOrThrow").mockImplementation((async (args: never) => {
          const latest = await originalFind(args);
          markFreshRead();
          await gate;
          return latest;
        }) as never);
      }
      return callback(tx);
    }, options]);
  }) as never);

  const pending = operation();
  const settledBeforeMutation = pending.then(
    () => { throw new Error("route settled before the fresh-read gate was released"); },
    (error: unknown) => { throw error; },
  );
  try {
    await Promise.race([freshRead, settledBeforeMutation]);
    await mutate();
    releaseFreshRead();
    return await pending;
  } finally {
    releaseFreshRead();
    await pending.catch(() => undefined);
    transactionSpy.mockRestore();
  }
}

async function outboxCount(orderId: string) {
  return db.jobOutbox.count({ where: { payload: { path: ["orderId"], equals: orderId } } });
}

describe("T-10 serializable story races", () => {
  it("rereads an invalid character PATCH committed after the fresh read", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.241";
    const response = await afterFreshRead(
      () => storyPost(storyRequest(order, ip), { params: Promise.resolve({ id: order.id }) }),
      async () => {
        const mutation = await patchDraft(new Request(`http://test.local/api/drafts/${order.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", "x-draft-token": order.guestToken },
          body: JSON.stringify({ heroes: [{ position: 0, name: " ", role: "", description: "" }] }),
        }), { params: Promise.resolve({ id: order.id }) });
        expect(mutation.status).toBe(200);
      },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "valid hero with name and photo or description required" });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson).toBeNull();
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect(await outboxCount(order.id)).toBe(0);
  });

  it("rereads a consent deletion committed after the fresh read", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.242";
    const response = await afterFreshRead(
      () => storyPost(storyRequest(order, ip), { params: Promise.resolve({ id: order.id }) }),
      async () => {
        await db.$transaction(async (tx) => {
          await tx.consent.deleteMany({ where: { orderId: order.id } });
          await tx.order.update({ where: { id: order.id }, data: { storyAnswers: { wishes: "consent race" } } });
        });
      },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "photo_processing consent required" });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson).toBeNull();
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect(await outboxCount(order.id)).toBe(0);
  });

  it("applies the claimed user's quota instead of the stale guest quota", async () => {
    process.env.STORY_QUOTA_USER_PER_MONTH = "0";
    const order = await makeOrder();
    const ip = "198.51.100.243";
    const response = await afterFreshRead(
      () => storyPost(storyRequest(order, ip), { params: Promise.resolve({ id: order.id }) }),
      async () => {
        const claim = await claimPost(await claimRequest(order));
        expect(claim.status).toBe(200);
      },
    );

    expect(response.status).toBe(429);
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.userId).not.toBeNull();
    expect(fresh.storyJson).toBeNull();
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect(await db.storyQuota.count({ where: { subject: `user:${fresh.userId}` } })).toBe(0);
    expect(await outboxCount(order.id)).toBe(0);
  });

  it("returns 404 without stale quota or outbox when a delete wins the race", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.244";
    const outcome = await afterFreshRead(
      () => storyPost(storyRequest(order, ip), { params: Promise.resolve({ id: order.id }) }),
      async () => {
        const deletion = await deleteDraft(new Request(`http://test.local/api/drafts/${order.id}`, {
          method: "DELETE",
          headers: { "x-draft-token": order.guestToken },
        }), { params: Promise.resolve({ id: order.id }) });
        expect(deletion.status).toBe(200);
      },
    ).then(
      (response) => ({ status: response.status }),
      () => ({ status: 0 }),
    );

    expect(outcome.status).toBe(404);
    expect(await db.order.findUnique({ where: { id: order.id } })).toBeNull();
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect(await outboxCount(order.id)).toBe(0);
  });
});

describe("T-10 serializable preview races", () => {
  it("applies the claimed user's quota instead of the stale guest quota", async () => {
    process.env.PREVIEW_QUOTA_USER_PER_MONTH = "0";
    const order = await makeOrder(true);
    const ip = "198.51.100.245";
    const response = await afterFreshRead(
      () => previewPost(previewRequest(order, ip), { params: Promise.resolve({ id: order.id }) }),
      async () => {
        const claim = await claimPost(await claimRequest(order));
        expect(claim.status).toBe(200);
      },
    );

    expect(response.status).toBe(429);
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.userId).not.toBeNull();
    expect(fresh.previewStep).toBe("not_started");
    expect(fresh.status).toBe("DRAFT");
    expect(await db.previewQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect(await db.previewQuota.count({ where: { subject: `user:${fresh.userId}` } })).toBe(0);
    expect(await outboxCount(order.id)).toBe(0);
  });

  it("rereads character and consent mutations committed after the fresh read", async () => {
    const order = await makeOrder(true);
    const ip = "198.51.100.246";
    const response = await afterFreshRead(
      () => previewPost(previewRequest(order, ip), { params: Promise.resolve({ id: order.id }) }),
      async () => {
        await db.$transaction(async (tx) => {
          await tx.character.updateMany({ where: { orderId: order.id }, data: { name: " ", description: "" } });
          await tx.consent.deleteMany({ where: { orderId: order.id } });
          await tx.order.update({ where: { id: order.id }, data: { storyAnswers: { wishes: "preview race" } } });
        });
      },
    );

    expect(response.status).toBe(400);
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.previewStep).toBe("not_started");
    expect(fresh.status).toBe("DRAFT");
    expect(await db.previewQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect(await outboxCount(order.id)).toBe(0);
  });

  it("returns 404 when the draft is deleted after the preview fresh read", async () => {
    const order = await makeOrder(true);
    const ip = "198.51.100.247";
    const response = await afterFreshRead(
      () => previewPost(previewRequest(order, ip), { params: Promise.resolve({ id: order.id }) }),
      async () => { await db.order.delete({ where: { id: order.id } }); },
    );

    expect(response.status).toBe(404);
    expect(await db.order.count({ where: { id: order.id } })).toBe(0);
    expect(await db.previewQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect(await outboxCount(order.id)).toBe(0);
  });
});
