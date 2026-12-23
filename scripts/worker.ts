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
import { ActiveFullGenerationClaims, createWorkerLifecycle } from "../src/lib/worker-lifecycle";
import { installWorkerErrorHandlers, sanitizeWorkerErrorMessage } from "../src/lib/worker-error-handlers";
import { flushJobOutbox, startJobOutboxRelay } from "../src/lib/job-outbox";
import { storage } from "../src/lib/storage";
import { runRetentionCleanup, scheduleRetentionCleanup } from "../src/lib/retention";

async function main() {
  env();
  const boss = await getBoss();
  const activeFullClaims = new ActiveFullGenerationClaims();
  await registerFlow2Handlers(boss, {
    db,
    runStory: runFlow2StoryJob,
    runCover: runFlow2CoverJob,
    runFull: runFlow2FullJob,
    createProviders: createFlow2Providers,
  }, { activeFullClaims });
  const recovery = await startStaleOrderReconciliation(
    () => reconcileStaleOrders(),
    { onError: (error) => console.error("[worker] stale-order reconcile error:", error) },
  );
  const outboxRelay = await startJobOutboxRelay(
    () => flushJobOutbox(),
    {
      onError: (error) => console.error(
        "[worker] job outbox relay error:",
        sanitizeWorkerErrorMessage(error instanceof Error ? error.message : "unknown outbox relay error"),
      ),
    },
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
  const dayMs = 24 * 60 * 60 * 1000;
  const retentionCleanup = scheduleRetentionCleanup(
    () => runRetentionCleanup({
      db,
      store: storage(),
      draftAfterMs: env().RETENTION_DRAFT_DAYS * dayMs,
      failedPhotosAfterMs: env().RETENTION_FAILED_PHOTOS_DAYS * dayMs,
      readySheetsAfterMs: env().RETENTION_READY_SHEETS_DAYS * dayMs,
      storyFilesAfterMs: env().RETENTION_STORY_FILES_DAYS * dayMs,
    }),
    {
      intervalMs: env().RETENTION_INTERVAL_MS,
      stopTimeoutMs: env().WORKER_SHUTDOWN_TIMEOUT_MS,
      onError: (error) => console.error("[worker] retention cleanup failed", error),
    },
  );

  const lifecycle = createWorkerLifecycle({
    boss,
    activeFullClaims,
    shutdownTimeoutMs: env().WORKER_SHUTDOWN_TIMEOUT_MS,
    controllers: [
      recovery,
      outboxRelay,
      paymentReconciliation,
      retentionCleanup,
      { stop: async () => { clearInterval(deliveryTimer); await delivery; } },
    ],
  });
  let shutdownStarted = false;
  let fatalShutdown = false;
  const shutdown = async (reason: string, exitCode: number) => {
    if (exitCode !== 0) fatalShutdown = true;
    if (shutdownStarted) return;
    shutdownStarted = true;
    try {
      const result = await lifecycle.stop();
      console.log(JSON.stringify({ event: "worker.stopped", reason, ...result }));
    } catch (error) {
      console.error(JSON.stringify({
        event: "worker.shutdown_error",
        error: sanitizeWorkerErrorMessage(error instanceof Error ? error.message : "unknown shutdown error"),
      }));
      exitCode = 1;
    } finally {
      process.exit(fatalShutdown ? 1 : exitCode);
    }
  };
  installWorkerErrorHandlers({
    logger: (entry) => console.error(JSON.stringify(entry)),
    onFatal: (event) => shutdown(event, 1),
  });
  process.on("SIGINT", () => { void shutdown("SIGINT", 0); });
  process.on("SIGTERM", () => { void shutdown("SIGTERM", 0); });
}

main().catch((error) => {
  console.error(JSON.stringify({
    event: "worker.startup_error",
    error: sanitizeWorkerErrorMessage(error instanceof Error ? error.message : "unknown startup error"),
  }));
  process.exit(1);
});
