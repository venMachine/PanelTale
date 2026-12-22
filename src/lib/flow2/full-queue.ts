import { enqueue, fullComicExpireInSeconds, QUEUES } from "../queue";

export type Flow2FullJobPayload = {
  orderId: string;
  revision: number;
  mode: "start" | "resume";
  flowVersion: 2;
  pageCount?: number;
};

export type EnqueueFlow2FullJobPayload = Flow2FullJobPayload & { pageCount: number };

/**
 * Постановка задания полной генерации flow2.
 * Единственная точка входа — webhook и другие flow2-маршруты.
 */
export async function enqueueFlow2FullComic(
  data: EnqueueFlow2FullJobPayload,
  options: { singletonKey?: string } = {},
) {
  return enqueue(QUEUES.fullBook, data, {
    singletonKey: options.singletonKey ?? `full:${data.orderId}:${data.revision}:${data.mode}`,
    retryLimit: 0,
    expireInSeconds: fullComicExpireInSeconds(data.pageCount),
  });
}
