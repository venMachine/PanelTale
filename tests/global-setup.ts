import "dotenv/config";

/**
 * Prisma migrations do not install pg-boss objects. A developer machine often
 * hides that dependency because its worker has already created the schema.
 * Start only the pg-boss lifecycle once, create the queues, and stop before
 * Vitest workers start. No job handlers or generation providers are launched.
 */
export default async function setup() {
  const { getBoss } = await import("../src/lib/queue");
  const boss = await getBoss();
  await boss.stop({ graceful: false, timeout: 1000, wait: true });
}
