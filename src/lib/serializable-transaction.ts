import { Prisma } from "@prisma/client";
import { db } from "./db";

const MAX_SERIALIZABLE_ATTEMPTS = 8;
const RETRY_BASE_MS = 5;

function isSerializationFailure(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  if (error.code === "P2034") return true;
  if (error.code !== "P2010" || !("meta" in error)) return false;
  const meta = error.meta;
  return typeof meta === "object" && meta !== null && "code" in meta && meta.code === "40001";
}

function retryDelay(attempt: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.min(100, RETRY_BASE_MS * 2 ** (attempt - 1))));
}

/** Retry the entire serializable unit so every fresh read and precondition is reevaluated. */
export async function withSerializableTransactionRetry<T>(
  callback: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (!isSerializationFailure(error) || attempt >= MAX_SERIALIZABLE_ATTEMPTS) throw error;
      await retryDelay(attempt);
    }
  }
}
