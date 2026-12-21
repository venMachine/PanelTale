import { enqueue, QUEUES } from "../queue";

export type Flow2FullJobPayload = {
  orderId: string;
  revision: number;
  mode: "start" | "resume";
  flowVersion: 2;
};

/**
 * Постановка задания полной генерации flow2.
 * Единственная точка входа — webhook и другие flow2-маршруты.
 */
export async function enqueueFlow2FullComic(
  data: Flow2FullJobPayload,
  options: { singletonKey?: string } = {},
) {
  return enqueue(QUEUES.fullBook, data, {
    singletonKey: options.singletonKey ?? `full:${data.orderId}:${data.revision}:${data.mode}`,
    retryLimit: 0,
  });
}
