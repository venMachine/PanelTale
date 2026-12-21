/**
 * Воркер очереди. Только flow2 обработчики: story, cover, fullBook.
 */
import "dotenv/config";
import { getBoss, QUEUES } from "../src/lib/queue";
import { db } from "../src/lib/db";
import { registerFlow2Handlers } from "../src/lib/flow2/worker-handlers";
import { runFlow2StoryJob } from "../src/lib/flow2/runner";
import { runFlow2CoverJob } from "../src/lib/flow2/cover-job";
import { runFlow2FullJob } from "../src/lib/flow2/full-job";
import { createFlow2Providers } from "../src/lib/flow2/providers";
import { createTelegramAdapter, deliverPendingAdminEvents } from "../src/lib/admin-events";
import { env } from "../src/lib/env";
import { reconcilePendingPayments, schedulePaymentReconciliation } from "../src/lib/flow2/webhook-handler";
import { reconcileStaleOrders, startStaleOrderReconciliation } from "../src/lib/flow2/recovery";

async function main() {
  const boss = await getBoss();
  await registerFlow2Handlers(boss, {
    db,
    runStory: runFlow2StoryJob,
    runCover: runFlow2CoverJob,
    runFull: runFlow2FullJob,
    createProviders: createFlow2Providers,
  });
  const recovery = await startStaleOrderReconciliation(
    () => reconcileStaleOrders(),
    { onError: (error) => console.error("[worker] stale-order reconcile error:", error) },
  );
  console.log("[worker] started, queues:", Object.values(QUEUES).join(", "));

  const telegram = createTelegramAdapter(env());
  let delivery: Promise<void> = Promise.resolve();
  const deliverAdminEvents = () => {
    delivery = delivery.then(async () => {
      try {
        const result = await deliverPendingAdminEvents({ database: db, adapter: telegram });
        if (result.failed) console.error(`[worker] Telegram delivery failed for ${result.failed} event(s)`);
      } catch (error) {
        console.error("[worker] admin event delivery cycle failed", error);
      }
    });
  };
  deliverAdminEvents();
  const deliveryTimer = setInterval(deliverAdminEvents, 15_000);
  const paymentReconciliation = schedulePaymentReconciliation(
    () => reconcilePendingPayments({
      onError: (externalId, error) => console.error(`[worker] payment reconcile failed for ${externalId}`, error),
    }),
  );

  const stop = async () => {
    clearInterval(deliveryTimer);
    await recovery.stop();
    await paymentReconciliation.stop();
    await delivery;
    await boss.stop({ graceful: true });
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
