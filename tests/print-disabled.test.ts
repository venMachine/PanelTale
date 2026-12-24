import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const previousPrintEnabled = process.env.PRINT_ENABLED;
delete process.env.PRINT_ENABLED;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-print-disabled";

let POST_DRAFT: typeof import("../src/app/api/drafts/route").POST;
let GET_DRAFT: typeof import("../src/app/api/drafts/[id]/route").GET;
let db: typeof import("../src/lib/db").db;
let printEnabledByDefault: () => boolean;
const createdOrderIds: string[] = [];
const originalGuestLimit = process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH;
const originalTrustedIpHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
const trustedIpHeader = "x-paneltale-test-client-ip";
const testIp = `fd00::${Array.from({ length: 4 }, () => randomBytes(2).toString("hex")).join(":")}`;
process.env.TRUSTED_CLIENT_IP_HEADER = trustedIpHeader;

function jsonReq(url: string, method: string, body: unknown, token?: string) {
  return new Request(`http://test.local${url}`, {
    method,
    headers: { "content-type": "application/json", [trustedIpHeader]: testIp, ...(token ? { "x-draft-token": token } : {}) },
    ...(method === "GET" || method === "HEAD" ? {} : { body: JSON.stringify(body) }),
  });
}

async function createDraft(productKind: "DIGITAL" | "PRINT") {
  return POST_DRAFT(jsonReq("/api/drafts", "POST", {
    locale: "ru",
    occasion: "birthday",
    styleId: "manga",
    pageCount: 100,
    productKind,
  }));
}

beforeAll(async () => {
  process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = "1000";
  ({ POST: POST_DRAFT } = await import("../src/app/api/drafts/route"));
  ({ GET: GET_DRAFT } = await import("../src/app/api/drafts/[id]/route"));
  ({ db } = await import("../src/lib/db"));
  const { env } = await import("../src/lib/env");
  printEnabledByDefault = () => env().PRINT_ENABLED;
});

afterAll(async () => {
  for (const id of createdOrderIds) await db.order.delete({ where: { id } }).catch(() => {});
  await db.guestDraftQuota.deleteMany({ where: { subject: `ip:${testIp}` } });
  await db.$disconnect();
  if (originalGuestLimit === undefined) delete process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH;
  else process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = originalGuestLimit;
  if (originalTrustedIpHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
  else process.env.TRUSTED_CLIENT_IP_HEADER = originalTrustedIpHeader;
  if (previousPrintEnabled === undefined) delete process.env.PRINT_ENABLED;
  else process.env.PRINT_ENABLED = previousPrintEnabled;
});

describe("T-04 PRINT_ENABLED=false draft behavior", () => {
  it("defaults PRINT_ENABLED to false", () => {
    expect(printEnabledByDefault()).toBe(false);
  });

  it("refuses a new PRINT draft with a clear 400", async () => {
    const res = await createDraft("PRINT");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "print is disabled" });
  });

  it("keeps an existing PRINT draft readable without converting it", async () => {
    const order = await db.order.create({
      data: {
        guestToken: randomUUID(),
        status: "DRAFT",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "PRINT",
        pageCount: 100,
      },
    });
    createdOrderIds.push(order.id);

    const res = await GET_DRAFT(
      jsonReq(`/api/drafts/${order.id}`, "GET", {}, order.guestToken),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).draft).toMatchObject({ id: order.id, productKind: "PRINT" });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).productKind).toBe("PRINT");
  });

  it("keeps DIGITAL draft creation unchanged", async () => {
    const res = await createDraft("DIGITAL");
    expect(res.status).toBe(201);
    const body = await res.json();
    createdOrderIds.push(body.id);
    expect(body.draft.productKind).toBe("DIGITAL");
  });
});
