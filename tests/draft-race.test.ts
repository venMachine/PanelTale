import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-race-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";

let db: typeof import("../src/lib/db").db;
let applyDraftPatch: typeof import("../src/lib/draft-patch").applyDraftPatch;
let requireDraft: typeof import("../src/lib/draft").requireDraft;
const createdOrders: string[] = [];

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ applyDraftPatch } = await import("../src/lib/draft-patch"));
  ({ requireDraft } = await import("../src/lib/draft"));
});

afterAll(async () => {
  for (const id of createdOrders) await db.order.delete({ where: { id } }).catch(() => {});
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("гонка PATCH с обратным порядком завершения", () => {
  it("новый PATCH побеждает, а поздний старый получает 409 и не меняет БД", async () => {
    const order = await db.order.create({
      data: {
        guestToken: `race-${Date.now()}`,
        status: "DRAFT",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 100,
      },
      include: { characters: true, consents: true },
    });
    createdOrders.push(order.id);
    const req = new Request(`http://test.local/api/drafts/${order.id}`, {
      headers: { "x-draft-token": order.guestToken },
    });
    const [oldSnapshot, newSnapshot] = await Promise.all([requireDraft(order.id, req), requireDraft(order.id, req)]);
    const ifMatchUpdatedAt = order.updatedAt.toISOString();
    const completion: string[] = [];
    const generationsBefore = await db.generation.count({ where: { orderId: order.id } });

    const older = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return applyDraftPatch(oldSnapshot, req, { styleId: "fairytale", pageCount: 20, ifMatchUpdatedAt });
    })().then((response) => {
      completion.push("older");
      return response;
    });
    const newer = applyDraftPatch(newSnapshot, req, { styleId: "superhero", pageCount: 40, ifMatchUpdatedAt }).then((response) => {
      completion.push("newer");
      return response;
    });

    const [newerResponse, olderResponse] = await Promise.all([newer, older]);
    expect(completion).toEqual(["newer", "older"]);
    expect(newerResponse.status).toBe(200);
    expect(olderResponse.status).toBe(409);

    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.styleId).toBe("superhero");
    expect(fresh.pageCount).toBe(40);
    expect(fresh.updatedAt.getTime()).toBeGreaterThan(order.updatedAt.getTime());
    expect(await db.generation.count({ where: { orderId: order.id } })).toBe(generationsBefore);
  });
});
