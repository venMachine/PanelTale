import type { GenerationKind } from "@prisma/client";
import { AITunnelError, type CallResult } from "./aitunnel";
import { db } from "./db";

/**
 * Обёртка над любым вызовом AITunnel: создаёт запись Generation, считает попытки,
 * пишет usage.cost_rub. Себестоимость заказа = сумма costRub его генераций.
 */
export async function tracked<T>(
  meta: {
    orderId?: string | null;
    kind: GenerationKind;
    targetId?: string;
    model: string;
    requestMeta?: Record<string, unknown>;
  },
  call: () => Promise<CallResult<T>>,
): Promise<T> {
  const gen = await db.generation.create({
    data: {
      orderId: meta.orderId ?? null,
      kind: meta.kind,
      targetId: meta.targetId,
      model: meta.model,
      status: "RUNNING",
      attempts: 1,
      requestMeta: (meta.requestMeta ?? {}) as object,
    },
  });
  try {
    const r = await call();
    await db.generation.update({
      where: { id: gen.id },
      data: {
        status: "SUCCEEDED",
        costRub: r.costRub ?? 0,
        finishedAt: new Date(),
        // Отложенная стоимость: сохраняем request id, воркер доберёт позже
        requestMeta: { ...(meta.requestMeta ?? {}), requestId: r.requestId, costPending: r.costRub === null },
      },
    });
    return r.data;
  } catch (err) {
    await db.generation.update({
      where: { id: gen.id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        error: err instanceof Error ? err.message.slice(0, 1000) : String(err),
        // Неудачные вызовы AITunnel не списывает (504 и ошибки провайдера — без оплаты)
        requestMeta: {
          ...(meta.requestMeta ?? {}),
          requestId: err instanceof AITunnelError ? err.requestId : undefined,
        },
      },
    });
    throw err;
  }
}

export async function orderCostRub(orderId: string): Promise<number> {
  const r = await db.generation.aggregate({ where: { orderId }, _sum: { costRub: true } });
  return Number(r._sum.costRub ?? 0);
}
