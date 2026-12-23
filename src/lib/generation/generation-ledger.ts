import type { GenerationKind, Prisma } from "@prisma/client";
import { db } from "../db";
import { writeStructuredLog, type StructuredLogger } from "../structured-log";

export const GENERATION_SPEND_LIMIT_BASE_RUB = 2_000;
export const GENERATION_SPEND_LIMIT_PER_PAGE_RUB = 60;

export class OrderSpendLimitError extends Error {
  readonly code = "order_spend_limit_exceeded";

  constructor(
    readonly orderId: string,
    readonly spentRub: number,
    readonly limitRub: number,
  ) {
    super(`Order generation spend limit reached: ${spentRub.toFixed(4)} / ${limitRub.toFixed(2)} RUB`);
    this.name = "OrderSpendLimitError";
  }
}

export class GenerationLedgerPersistenceError extends Error {
  readonly code = "generation_ledger_persistence_failed";

  constructor(message: string, readonly errors: unknown[]) {
    super(message);
    this.name = "GenerationLedgerPersistenceError";
  }
}

export function isGenerationLedgerPersistenceError(error: unknown): error is GenerationLedgerPersistenceError {
  return error instanceof GenerationLedgerPersistenceError
    || (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "generation_ledger_persistence_failed");
}

export class PaidGenerationPostProcessingError extends Error {
  readonly code = "paid_generation_postprocessing_failed";

  constructor(message: string, readonly originalError: unknown) {
    super(message);
    this.name = "PaidGenerationPostProcessingError";
  }
}

export function isPaidGenerationPostProcessingError(error: unknown): error is PaidGenerationPostProcessingError {
  return error instanceof PaidGenerationPostProcessingError
    || (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "paid_generation_postprocessing_failed");
}

export function isOrderSpendLimitError(error: unknown): error is OrderSpendLimitError {
  return error instanceof OrderSpendLimitError
    || (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "order_spend_limit_exceeded");
}

interface SpendLimitEnv {
  [key: string]: string | undefined;
  GENERATION_SPEND_LIMIT_BASE_RUB?: string;
  GENERATION_SPEND_LIMIT_PER_PAGE_RUB?: string;
}

function limitPart(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a non-negative number`);
  return value;
}

export function orderGenerationSpendLimitRub(pageCount: number, env: SpendLimitEnv = process.env): number {
  if (!Number.isInteger(pageCount) || pageCount < 1) throw new Error("pageCount must be a positive integer");
  const base = limitPart(env.GENERATION_SPEND_LIMIT_BASE_RUB, GENERATION_SPEND_LIMIT_BASE_RUB, "GENERATION_SPEND_LIMIT_BASE_RUB");
  const perPage = limitPart(env.GENERATION_SPEND_LIMIT_PER_PAGE_RUB, GENERATION_SPEND_LIMIT_PER_PAGE_RUB, "GENERATION_SPEND_LIMIT_PER_PAGE_RUB");
  return base + perPage * pageCount;
}

export interface OrderGenerationAttemptOptions {
  orderId: string;
  kind: GenerationKind;
  model: string;
  revision: number;
  attempt?: number;
  pageNumber?: number;
  targetId?: string;
  requestMeta?: Record<string, unknown>;
  onCreated?: (generationId: string) => void;
  logger?: StructuredLogger;
}

async function updateGenerationWithRetries(args: Prisma.GenerationUpdateArgs) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await db.generation.update(args);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** Attach final QA metadata to every image attempt that contributed to the result. */
export async function updateOrderGenerationAttemptsMetadata(
  generationIds: string[],
  metadata: Record<string, unknown>,
): Promise<void> {
  if (generationIds.length === 0 || Object.keys(metadata).length === 0) return;
  try {
    const rows = await db.generation.findMany({
      where: { id: { in: generationIds } },
      select: { id: true, requestMeta: true },
    });
    for (const row of rows) {
      const previous = typeof row.requestMeta === "object" && row.requestMeta !== null && !Array.isArray(row.requestMeta)
        ? row.requestMeta as Record<string, unknown>
        : {};
      const sanitizedMetadata = sanitizeDbJson(metadata) as Record<string, unknown>;
      await updateGenerationWithRetries({
        where: { id: row.id },
        data: { requestMeta: { ...previous, ...sanitizedMetadata } as Prisma.InputJsonValue },
      });
    }
  } catch (error) {
    throw new GenerationLedgerPersistenceError(
      `generation-ledger metadata persistence failed: ${safeErrorText(error)}`,
      [error],
    );
  }
}

function safeDbText(text: string, maxLength = 500): string {
  return text
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "?")
    .slice(0, maxLength);
}

function sanitizeDbJson(value: unknown): unknown {
  if (typeof value === "string") return safeDbText(value);
  if (Array.isArray(value)) return value.map(sanitizeDbJson);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, sanitizeDbJson(item)]),
    );
  }
  return value;
}

function safeErrorText(error: unknown): string {
  return safeDbText(error instanceof Error ? error.message : "unknown");
}

function resultField<T>(value: unknown, key: string): T | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  return (value as Record<string, unknown>)[key] as T | undefined;
}

function costOf(value: unknown): number | null {
  const cost = resultField<unknown>(value, "costRub");
  return typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? cost : null;
}

function requestIdOf(value: unknown): string | null {
  const requestId = resultField<unknown>(value, "requestId");
  return typeof requestId === "string" && requestId.length > 0 ? safeDbText(requestId, 200) : null;
}

function metaWithResult(
  base: Record<string, unknown>,
  result: unknown,
): Prisma.InputJsonValue {
  const requestId = requestIdOf(result);
  const attempts = resultField<unknown>(result, "attempts");
  return {
    ...base,
    ...(requestId ? { requestId } : {}),
    ...(Array.isArray(attempts) ? { attempts: sanitizeDbJson(attempts) } : {}),
  } as Prisma.InputJsonValue;
}

/**
 * Runs one paid provider attempt with a persistent Generation ledger row.
 * A per-order advisory transaction lock serializes attempts until their final cost is known.
 * Ledger writes use separate transactions, so a process crash cannot roll back a paid attempt.
 */
export async function runOrderGenerationAttempt<T>(
  options: OrderGenerationAttemptOptions,
  call: () => Promise<T>,
): Promise<T> {
  const attempt = options.attempt ?? 1;
  const logger = options.logger ?? writeStructuredLog;
  const logContext = {
    orderId: options.orderId,
    operation: options.kind as string,
    attempt,
    revision: options.revision,
    modelId: options.model,
    ...(options.pageNumber !== undefined ? { pageNumber: options.pageNumber } : {}),
  };
  const baseMeta: Record<string, unknown> = {
    ...options.requestMeta,
    revision: options.revision,
    attempt,
    ...(options.pageNumber !== undefined ? { pageNumber: options.pageNumber } : {}),
  };
  let result!: T;
  let callCompleted = false;
  let terminalError: unknown = null;

  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${options.orderId}))`;
      const orders = await tx.$queryRaw<Array<{ pageCount: number | null }>>`
        SELECT "pageCount" FROM "Order" WHERE "id" = ${options.orderId}
      `;
      const order = orders[0];
      if (!order) throw new Error("Order not found before a paid generation attempt");
      if (!order.pageCount) throw new Error("pageCount is required before a paid generation attempt");
      const aggregate = await tx.generation.aggregate({
        where: { orderId: options.orderId },
        _sum: { costRub: true },
      });
      const spentRub = Number(aggregate._sum.costRub ?? 0);
      const limitRub = orderGenerationSpendLimitRub(order.pageCount);
      if (spentRub >= limitRub) throw new OrderSpendLimitError(options.orderId, spentRub, limitRub);

      const ledger = await db.generation.create({
        data: {
          orderId: options.orderId,
          kind: options.kind,
          targetId: options.targetId,
          model: options.model,
          status: "RUNNING",
          attempts: attempt,
          costRub: null,
          requestMeta: baseMeta as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
      options.onCreated?.(ledger.id);

      try {
        result = await call();
        callCompleted = true;
      } catch (error) {
        try {
          await updateGenerationWithRetries({
            where: { id: ledger.id },
            data: {
              status: "FAILED",
              finishedAt: new Date(),
              costRub: costOf(error),
              error: safeErrorText(error),
              requestMeta: metaWithResult(baseMeta, error),
            },
          });
          terminalError = error;
          throw error;
        } catch (persistenceError) {
          if (persistenceError === error) throw error;
          terminalError = new GenerationLedgerPersistenceError(
            `${safeErrorText(error)}; generation-ledger failure persistence failed: ${safeErrorText(persistenceError)}`,
            [error, persistenceError],
          );
          throw terminalError;
        }
      }

      try {
        await updateGenerationWithRetries({
          where: { id: ledger.id },
          data: {
            status: "SUCCEEDED",
            finishedAt: new Date(),
            costRub: costOf(result),
            requestMeta: metaWithResult(baseMeta, result),
          },
        });
      } catch (persistenceError) {
        terminalError = new GenerationLedgerPersistenceError(
          `generation-ledger success persistence failed after paid call: ${safeErrorText(persistenceError)}`,
          [persistenceError],
        );
        throw terminalError;
      }
    }, { maxWait: 30_000, timeout: 15 * 60_000 });
  } catch (error) {
    if (callCompleted) {
      if (terminalError) {
        logger({ level: "error", event: "generation.ledger_error", ...logContext, costRub: costOf(result), error: terminalError });
        logger({ level: "info", event: "generation.completed", ...logContext, costRub: costOf(result) });
        throw terminalError;
      }
      logger({ level: "error", event: "generation.ledger_error", ...logContext, error });
      logger({ level: "info", event: "generation.completed", ...logContext, costRub: costOf(result) });
      return result;
    }
    logger({ level: "error", event: "generation.failed", ...logContext, costRub: costOf(error), error });
    if (terminalError) throw terminalError;
    throw error;
  }
  logger({ level: "info", event: "generation.completed", ...logContext, costRub: costOf(result) });
  return result;
}
