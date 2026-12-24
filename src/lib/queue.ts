import PgBoss from "pg-boss";
import { env } from "./env";

/**
 * Очередь задач на PostgreSQL (pg-boss): ретраи с экспоненциальной задержкой,
 * без отдельного Redis. Воркер — отдельный процесс (scripts/worker.ts).
 */
export const QUEUES = {
  story: "book.story",
  cover: "book.cover",
  fullBook: "book.full",
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export interface QueueExpiryConfig {
  storySeconds: number;
  coverSeconds: number;
  fullBaseSeconds: number;
  fullPerPageSeconds: number;
}

// Worst case per full-comic page: 2 VLM rounds, each with up to three
// 8-minute image attempts and two 1-minute VLM attempts (52 minutes).
// Story has three 10-minute provider attempts; cover includes fallbacks/sheets.
export const QUEUE_EXPIRY_DEFAULTS: QueueExpiryConfig = {
  storySeconds: 60 * 60,
  coverSeconds: 2 * 60 * 60,
  fullBaseSeconds: 60 * 60,
  fullPerPageSeconds: 60 * 60,
};

// pg-boss v10 rejects expireInSeconds / 3600 >= 24.
export const MAX_PGBOSS_EXPIRE_SECONDS = 24 * 60 * 60 - 1;
const MAX_CONFIGURED_PAGE_COUNT = 300;

function expiryConfig(): QueueExpiryConfig {
  const config = env();
  return {
    storySeconds: config.FLOW2_STORY_EXPIRE_SECONDS,
    coverSeconds: config.FLOW2_COVER_EXPIRE_SECONDS,
    fullBaseSeconds: config.FLOW2_FULL_EXPIRE_BASE_SECONDS,
    fullPerPageSeconds: config.FLOW2_FULL_EXPIRE_PER_PAGE_SECONDS,
  };
}

export function fullComicExpireInSeconds(
  pageCount: number,
  config: QueueExpiryConfig = expiryConfig(),
): number {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new Error(`pageCount must be a positive integer, got ${pageCount}`);
  }
  return Math.min(
    MAX_PGBOSS_EXPIRE_SECONDS,
    config.fullBaseSeconds + pageCount * config.fullPerPageSeconds,
  );
}

export function queueDefinitions(config: QueueExpiryConfig = expiryConfig()) {
  const retry = { retryLimit: 3, retryDelay: 20, retryBackoff: true };
  return [
    { name: QUEUES.story, ...retry, expireInSeconds: config.storySeconds },
    { name: QUEUES.cover, ...retry, expireInSeconds: config.coverSeconds },
    {
      name: QUEUES.fullBook,
      ...retry,
      expireInSeconds: fullComicExpireInSeconds(MAX_CONFIGURED_PAGE_COUNT, config),
    },
  ];
}

let boss: PgBoss | null = null;

export async function getBoss(): Promise<PgBoss> {
  if (!boss) {
    boss = new PgBoss({ connectionString: env().DATABASE_URL, schema: "pgboss" });
    boss.on("error", (e: Error) =>console.error("[pg-boss]", e));
    await boss.start();
    for (const { name, ...options } of queueDefinitions()) {
      await boss.createQueue(name, { name, ...options });
    }
  }
  return boss;
}

export async function enqueue(
  name: QueueName,
  data: object,
  opts: { id?: string; singletonKey?: string; retryLimit?: number; expireInSeconds?: number } = {},
) {
  const b = await getBoss();
  return b.send(name, data, opts);
}
