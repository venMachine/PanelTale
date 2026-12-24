import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

let db: typeof import("../src/lib/db").db;
let draftPost: typeof import("../src/app/api/drafts/route").POST;
const createdOrders: string[] = [];
const createdUsers: string[] = [];
const ips = ["198.51.100.241", "198.51.100.242", "198.51.100.243"];
const originalTrustedHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
const originalGuestLimit = process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH;

beforeAll(async () => {
  process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
  process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = "100";
  ({ db } = await import("../src/lib/db"));
  ({ POST: draftPost } = await import("../src/app/api/drafts/route"));
});

beforeEach(() => {
  process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = "100";
});

afterAll(async () => {
  for (const id of createdOrders) await db.order.delete({ where: { id } }).catch(() => {});
  for (const id of createdUsers) await db.user.delete({ where: { id } }).catch(() => {});
  await db.$executeRaw`DELETE FROM "GuestDraftQuota" WHERE subject IN (${`ip:${ips[0]}`}, ${`ip:${ips[1]}`}, ${`ip:${ips[2]}`})`.catch(() => {});
  await db.$disconnect();
  if (originalTrustedHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
  else process.env.TRUSTED_CLIENT_IP_HEADER = originalTrustedHeader;
  if (originalGuestLimit === undefined) delete process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH;
  else process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = originalGuestLimit;
});

function request(ip: string) {
  return new Request("http://test.local/api/drafts", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nginx-client-ip": ip },
    body: JSON.stringify({ locale: "ru", occasion: "birthday", styleId: "manga", pageCount: 100, productKind: "DIGITAL" }),
  });
}

async function createDraft(ip: string) {
  const response = await draftPost(request(ip));
  const body = await response.json() as { id?: string };
  if (body.id) createdOrders.push(body.id);
  return { response, body };
}

describe("T-10 immutable guest draft quota", () => {
  it("does not restore capacity when a guest order is deleted or claimed", async () => {
    process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = "1";
    const deletedIp = ips[0]!;
    const firstDeleted = await createDraft(deletedIp);
    expect(firstDeleted.response.status).toBe(201);
    await db.order.delete({ where: { id: firstDeleted.body.id! } });
    const afterDelete = await createDraft(deletedIp);
    expect(afterDelete.response.status).toBe(429);

    const claimedIp = ips[1]!;
    const user = await db.user.create({ data: { email: `t10-ledger-${Date.now()}@example.test` } });
    createdUsers.push(user.id);
    const firstClaimed = await createDraft(claimedIp);
    expect(firstClaimed.response.status).toBe(201);
    await db.order.update({ where: { id: firstClaimed.body.id! }, data: { userId: user.id } });
    const afterClaim = await createDraft(claimedIp);
    expect(afterClaim.response.status).toBe(429);

    expect(await db.guestDraftQuota.count({ where: { subject: `ip:${deletedIp}` } })).toBe(1);
    expect(await db.guestDraftQuota.count({ where: { subject: `ip:${claimedIp}` } })).toBe(1);
  });

  it("rejects at zero limit instead of treating zero as unlimited", async () => {
    process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = "0";
    const ip = ips[2]!;
    const { response, body } = await createDraft(ip);

    expect(response.status).toBe(429);
    expect(body).toEqual({ error: "guest draft limit reached" });
    expect(await db.order.count({ where: { clientIp: ip } })).toBe(0);
    expect(await db.guestDraftQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
  });
});
