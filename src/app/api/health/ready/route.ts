import { randomUUID } from "node:crypto";
import { db } from "../../../../lib/db";
import { createReadinessHandler } from "../../../../lib/readiness";
import { storage } from "../../../../lib/storage";

async function checkStoredBytes() {
  const store = storage();
  const key = `.health/${randomUUID()}`;
  const expected = Buffer.from("ready");
  await store.put(key, expected, "text/plain");
  try {
    const actual = await store.get(key);
    if (!actual?.equals(expected)) throw new Error("Storage readiness probe mismatch");
  } finally {
    await store.delete(key);
  }
}

export const GET = createReadinessHandler({
  checkDatabase: async () => {
    await db.$queryRaw`SELECT 1`;
  },
  checkStorage: checkStoredBytes,
});
