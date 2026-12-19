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

export class DisabledTelegramAdapter implements TelegramAdapter {
  async sendAdminEvent(): Promise<void> {
    throw new Error("Telegram delivery is disabled");
  }
}
