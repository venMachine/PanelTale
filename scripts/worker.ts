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

async function main() {
  const boss = await getBoss();
  await registerFlow2Handlers(boss, {
    db,
    runStory: runFlow2StoryJob,
    runCover: runFlow2CoverJob,
    runFull: runFlow2FullJob,
    createProviders: createFlow2Providers,
  });
  console.log("[worker] started, queues:", Object.values(QUEUES).join(", "));
  const stop = async () => {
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
