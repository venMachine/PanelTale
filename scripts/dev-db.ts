/**
 * Встроенный PostgreSQL для локальной разработки без Docker.
 * Порт из DATABASE_URL (по умолчанию 54329), каталог данных задаёт PANELTALE_DB_DIR.
 */
import "dotenv/config";
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";
import { resolveDevDbConfig } from "./dev-db-config";

const { dataDir, port } = resolveDevDbConfig();
const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "paneltale",
  password: "paneltale",
  port,
  persistent: true,
});

async function main() {
  const fresh = !existsSync(path.join(dataDir, "PG_VERSION"));
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase("paneltale");
  console.log(`Postgres: postgresql://paneltale:***@localhost:${port}/paneltale`);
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
