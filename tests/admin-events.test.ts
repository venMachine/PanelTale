import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../src/lib/db";
import { createTelegramAdapter, deliverPendingAdminEvents, TelegramBotAdapter, type TelegramAdapter } from "../src/lib/admin-events";

const ids: string[] = [];
async function event(status = "pending") {
  const row = await db.adminEvent.create({
    data: {
      orderId: "notification-test",
      revision: 1,
      eventType: "generation_interrupted",
      safeText: `safe alert ${Math.random()}`,
      deliveryStatus: status,
    },
  });
  ids.push(row.id);
  return row;
}

beforeEach(async () => {
  await db.adminEvent.deleteMany({ where: { orderId: "notification-test" } });
});

afterAll(async () => {
  await db.adminEvent.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
});

describe("Telegram admin alerts", () => {
  it("sends safeText through Telegram Bot API without HTML parsing", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const adapter = new TelegramBotAdapter("token", "chat", fetchMock);
    await adapter.sendAdminEvent({ safeText: "order <b>must stay literal</b>" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.telegram.org/bottoken/sendMessage");
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({ chat_id: "chat", text: "order <b>must stay literal</b>" });
    expect(body.parse_mode).toBeUndefined();
  });

  it("creates Telegram delivery only with both credentials", () => {
    expect(createTelegramAdapter({ TELEGRAM_BOT_TOKEN: "", TELEGRAM_CHAT_ID: "" })).toBeNull();
    expect(createTelegramAdapter({ TELEGRAM_BOT_TOKEN: "token", TELEGRAM_CHAT_ID: "" })).toBeNull();
    expect(createTelegramAdapter({ TELEGRAM_BOT_TOKEN: "", TELEGRAM_CHAT_ID: "chat" })).toBeNull();
    expect(createTelegramAdapter({ TELEGRAM_BOT_TOKEN: "token", TELEGRAM_CHAT_ID: "chat" })).toBeInstanceOf(TelegramBotAdapter);
  });

  it("marks an event sent after a successful Telegram delivery", async () => {
    const row = await event();
    const adapter: TelegramAdapter = { sendAdminEvent: vi.fn(async () => {}) };
    const result = await deliverPendingAdminEvents({ database: db, adapter, eventIds: [row.id] });
    expect(result.sent).toBe(1);
    expect(adapter.sendAdminEvent).toHaveBeenCalledWith(expect.objectContaining({ id: row.id }));
    expect((await db.adminEvent.findUniqueOrThrow({ where: { id: row.id } })).deliveryStatus).toBe("sent");
  });

  it("records failure and retries the same event on the next cycle", async () => {
    const row = await event();
    const failing: TelegramAdapter = { sendAdminEvent: vi.fn(async () => { throw new Error("network down"); }) };
    expect((await deliverPendingAdminEvents({ database: db, adapter: failing, eventIds: [row.id] })).failed).toBe(1);
    expect((await db.adminEvent.findUniqueOrThrow({ where: { id: row.id } })).deliveryStatus).toBe("failed");

    const recovered: TelegramAdapter = { sendAdminEvent: vi.fn(async () => {}) };
    expect((await deliverPendingAdminEvents({ database: db, adapter: recovered, eventIds: [row.id] })).sent).toBe(1);
    expect((await db.adminEvent.findUniqueOrThrow({ where: { id: row.id } })).deliveryStatus).toBe("sent");
  });

  it("marks alerts disabled instead of pretending delivery without credentials", async () => {
    const row = await event();
    const result = await deliverPendingAdminEvents({ database: db, adapter: null, eventIds: [row.id] });
    expect(result.disabled).toBeGreaterThanOrEqual(1);
    expect((await db.adminEvent.findUniqueOrThrow({ where: { id: row.id } })).deliveryStatus).toBe("disabled");
  });
});
