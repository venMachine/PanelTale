import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const captchaMocks = vi.hoisted(() => ({
  required: vi.fn<() => boolean>(),
  validate: vi.fn<(token?: string | null) => Promise<{ ok: boolean; skipped: boolean }>>(),
}));

vi.mock("../src/lib/captcha", () => ({
  isCaptchaRequired: captchaMocks.required,
  validateCaptcha: captchaMocks.validate,
}));

let db: typeof import("../src/lib/db").db;
let storyPost: typeof import("../src/app/api/drafts/[id]/story/generate/route").POST;
const createdOrders: string[] = [];
const createdUsers: string[] = [];
const quotaSubjects = new Set<string>();
const originalTrustedHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
const originalStoryLimit = process.env.STORY_QUOTA_IP_PER_MONTH;

beforeAll(async () => {
  process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
  process.env.STORY_QUOTA_IP_PER_MONTH = "100";
  ({ db } = await import("../src/lib/db"));
  ({ POST: storyPost } = await import("../src/app/api/drafts/[id]/story/generate/route"));
});

beforeEach(() => {
  captchaMocks.required.mockReset().mockReturnValue(false);
  captchaMocks.validate.mockReset();
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.$executeRaw`DELETE FROM pgboss.job WHERE data->>${"orderId"} = ${id}`.catch(() => {});
    await db.jobOutbox.deleteMany({ where: { payload: { path: ["orderId"], equals: id } } });
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  for (const id of createdUsers) await db.user.delete({ where: { id } }).catch(() => {});
  for (const subject of quotaSubjects) await db.storyQuota.deleteMany({ where: { subject } });
  await db.$disconnect();
  if (originalTrustedHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
  else process.env.TRUSTED_CLIENT_IP_HEADER = originalTrustedHeader;
  if (originalStoryLimit === undefined) delete process.env.STORY_QUOTA_IP_PER_MONTH;
  else process.env.STORY_QUOTA_IP_PER_MONTH = originalStoryLimit;
});

async function makeOrder(userId?: string) {
  const order = await db.order.create({
    data: {
      guestToken: `t10-captcha-${Date.now()}-${Math.random()}`,
      userId,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 50,
      storyAnswers: { wishes: "old wishes" },
      characters: { create: [{ position: 0, name: "Маша", role: "", description: "Рыжая", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
    },
  });
  createdOrders.push(order.id);
  return order;
}

function request(order: { id: string; guestToken: string }, ip: string, captchaToken?: string) {
  quotaSubjects.add(`ip:${ip}`);
  return new Request(`http://test.local/api/drafts/${order.id}/story/generate`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-draft-token": order.guestToken,
      "x-nginx-client-ip": ip,
    },
    body: JSON.stringify({ wishes: "new wishes", ...(captchaToken === undefined ? {} : { captchaToken }) }),
  });
}

async function jobCount(orderId: string) {
  const rows = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = ${"book.story"} AND data->>${"orderId"} = ${orderId}`;
  return Number(rows[0]?.count ?? 0);
}

describe("T-10 guest story captcha", () => {
  it("rejects missing and invalid tokens before any write, then accepts a valid token", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.201";
    captchaMocks.required.mockReturnValue(true);
    captchaMocks.validate.mockImplementation(async (token) => ({ ok: token === "valid", skipped: false }));

    const missing = await storyPost(request(order, ip), { params: Promise.resolve({ id: order.id }) });
    expect(missing.status).toBe(403);
    expect(await missing.json()).toEqual({ error: "captcha_failed" });
    expect(captchaMocks.validate).toHaveBeenLastCalledWith(undefined);
    expect(await jobCount(order.id)).toBe(0);
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyAnswers).toEqual({ wishes: "old wishes" });

    const invalid = await storyPost(request(order, ip, "invalid"), { params: Promise.resolve({ id: order.id }) });
    expect(invalid.status).toBe(403);
    expect(captchaMocks.validate).toHaveBeenLastCalledWith("invalid");
    expect(await jobCount(order.id)).toBe(0);
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson).toBeNull();

    const valid = await storyPost(request(order, ip, "valid"), { params: Promise.resolve({ id: order.id }) });
    expect(valid.status).toBe(202);
    expect(captchaMocks.validate).toHaveBeenLastCalledWith("valid");
    expect(await jobCount(order.id)).toBe(1);
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
  });

  it("keeps captcha disabled behavior unchanged", async () => {
    const order = await makeOrder();
    const response = await storyPost(request(order, "198.51.100.202"), { params: Promise.resolve({ id: order.id }) });
    expect(response.status).toBe(202);
    expect(captchaMocks.validate).not.toHaveBeenCalled();
  });

  it("does not require captcha for an authenticated user's order", async () => {
    const user = await db.user.create({ data: { email: `t10-captcha-${Date.now()}@example.test` } });
    createdUsers.push(user.id);
    const order = await makeOrder(user.id);
    captchaMocks.required.mockReturnValue(true);
    captchaMocks.validate.mockResolvedValue({ ok: false, skipped: false });

    const response = await storyPost(request(order, "198.51.100.203"), { params: Promise.resolve({ id: order.id }) });
    expect(response.status).toBe(202);
    expect(captchaMocks.validate).not.toHaveBeenCalled();
  });
});
