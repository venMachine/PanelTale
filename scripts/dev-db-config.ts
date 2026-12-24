import path from "node:path";

type DevDbEnv = {
  NODE_ENV?: string;
  DATABASE_URL?: string;
  PANELTALE_DB_DIR?: string;
};

export function resolveDevDbConfig(env: DevDbEnv = process.env) {
  const databaseUrl = env.DATABASE_URL ? new URL(env.DATABASE_URL) : undefined;
  const port = databaseUrl?.port ? Number(databaseUrl.port) : 54329;
  const dataDir = path.resolve(env.PANELTALE_DB_DIR ?? ".data/pg");

  return { dataDir, port };
}
