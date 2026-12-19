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

let boss: PgBoss | null = null;

export async function getBoss(): Promise<PgBoss> {
  if (!boss) {
    boss = new PgBoss({ connectionString: env().DATABASE_URL, schema: "pgboss" });
    boss.on("error", (e: Error) =>console.error("[pg-boss]", e));
    await boss.start();
    for (const name of Object.values(QUEUES)) {
      await boss.createQueue(name, {
        name,
        retryLimit: 3,
        retryDelay: 20,
        retryBackoff: true,
        expireInSeconds: 60 * 30,
      });
    }
  }
  return boss;
}

export async function enqueue(name: QueueName, data: object, opts: { singletonKey?: string; retryLimit?: number } = {}) {
  const b = await getBoss();
  return b.send(name, data, opts);
}
