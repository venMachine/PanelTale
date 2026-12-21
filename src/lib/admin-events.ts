import { db } from "./db";

export type AdminEventType =
  | "primary_model_unavailable"
  | "fallback_model_selected"
  | "second_fallback_selected"
  | "all_models_unavailable"
  | "availability_unknown"
  | "generation_interrupted"
  | "review_started"
  | "review_completed"
  | "review_failed"
  | "vlm_qa_unavailable"
  | "vlm_qa_failed"
  | "vlm_qa_retry"
  | "typesetting_fallback_expanded"
  | "typesetting_all_failed"
  | "character_sheet_failed";

export async function createAdminEvent(input: {
  orderId: string;
  revision: number;
  eventType: AdminEventType;
  modelId?: string;
  reason?: string;
  pageNumber?: number;
}) {
  const model = input.modelId ? `, model=${input.modelId}` : "";
  const page = input.pageNumber === undefined ? "" : `, page=${input.pageNumber}`;
  const reason = input.reason ? `, reason=${input.reason.slice(0, 160)}` : "";
  const safeText = `${input.eventType}: order=${input.orderId}, revision=${input.revision}${model}${page}${reason}`;
  return db.adminEvent.create({
    data: {
      orderId: input.orderId,
      revision: input.revision,
      eventType: input.eventType,
      modelId: input.modelId,
      reason: input.reason?.slice(0, 500),
      pageNumber: input.pageNumber,
      safeText,
      deliveryStatus: "pending",
    },
  });
}

export interface TelegramAdapter {
  sendAdminEvent(event: unknown): Promise<void>;
}

export async function deliverPendingAdminEvents(input: {
  database: typeof db;
  adapter: TelegramAdapter | null;
  eventIds?: string[];
  limit?: number;
}) {
  const pending = await input.database.adminEvent.findMany({
    where: {
      deliveryStatus: { in: ["pending", "failed"] },
      ...(input.eventIds ? { id: { in: input.eventIds } } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: input.limit ?? 50,
  });
  if (!input.adapter) {
    const result = await input.database.adminEvent.updateMany({
      where: { id: { in: pending.map((event) => event.id) } },
      data: { deliveryStatus: "disabled" },
    });
    return { sent: 0, failed: 0, disabled: result.count };
  }

  let sent = 0;
  let failed = 0;
  for (const event of pending) {
    try {
      await input.adapter.sendAdminEvent(event);
      await input.database.adminEvent.update({
        where: { id: event.id },
        data: { deliveryStatus: "sent" },
      });
      sent += 1;
    } catch {
      await input.database.adminEvent.update({
        where: { id: event.id },
        data: { deliveryStatus: "failed" },
      });
      failed += 1;
    }
  }
  return { sent, failed, disabled: 0 };
}

export class DisabledTelegramAdapter implements TelegramAdapter {
  async sendAdminEvent(): Promise<void> {
    throw new Error("Telegram delivery is disabled");
  }
}

export class TelegramBotAdapter implements TelegramAdapter {
  constructor(
    private readonly token: string,
    private readonly chatId: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async sendAdminEvent(event: unknown): Promise<void> {
    const safeText = (event as { safeText?: unknown } | null)?.safeText;
    if (typeof safeText !== "string" || safeText.length === 0) {
      throw new Error("Admin event has no safeText");
    }
    const response = await this.fetchImpl(
      `https://api.telegram.org/bot${this.token}/sendMessage`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: this.chatId, text: safeText }),
      },
    );
    if (!response.ok) {
      throw new Error(`Telegram delivery failed with HTTP ${response.status}`);
    }
  }
}

export function createTelegramAdapter(config: {
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_CHAT_ID: string;
}): TelegramAdapter | null {
  if (!config.TELEGRAM_BOT_TOKEN || !config.TELEGRAM_CHAT_ID) return null;
  return new TelegramBotAdapter(config.TELEGRAM_BOT_TOKEN, config.TELEGRAM_CHAT_ID);
}
