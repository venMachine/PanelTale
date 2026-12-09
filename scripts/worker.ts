/**
 * Воркер очереди. Обработчики подключаются по мере готовности этапов.
 */
import "dotenv/config";
import { getBoss, QUEUES } from "../src/lib/queue";

async function main() {
  const boss = await getBoss();
  // Обработчики генерации появятся на этапе 2 (src/pipeline/*).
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
