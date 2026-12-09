/**
 * Встроенный PostgreSQL для локальной разработки без Docker.
 * Порт 54329, данные в .data/pg. Ctrl+C — остановка.
 */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

const dataDir = path.resolve(".data/pg");
const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "paneltale",
  password: "paneltale",
  port: 54329,
  persistent: true,
});

async function main() {
  const fresh = !existsSync(path.join(dataDir, "PG_VERSION"));
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase("paneltale");
  console.log("Postgres: postgresql://paneltale:paneltale@localhost:54329/paneltale");
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
