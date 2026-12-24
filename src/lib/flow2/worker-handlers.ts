import type PgBoss from "pg-boss";
import type { Prisma, PrismaClient } from "@prisma/client";
import { QUEUES } from "../queue";
import { runFlow2StoryJob } from "./runner";
import { runFlow2CoverJob } from "./cover-job";
import { runFlow2FullJob } from "./full-job";
import { createFlow2Providers } from "./providers";
import type { ActiveFullGenerationClaims } from "../worker-lifecycle";
import { writeStructuredLog, type StructuredLogger } from "../structured-log";

export interface Flow2WorkerDeps {
  db: PrismaClient;
  runStory: typeof runFlow2StoryJob;
  runCover: typeof runFlow2CoverJob;
  runFull: typeof runFlow2FullJob;
  createProviders: typeof createFlow2Providers;
}

interface StoryJobData {
  orderId: string;
  revision: number;
  wishes: string;
}

interface CoverJobData {
  orderId: string;
}

interface FullJobData {
  orderId: string;
  revision?: number;
  mode?: string;
  flowVersion?: number;
}

async function handleStory(data: StoryJobData, deps: Flow2WorkerDeps) {
  let currentStoryJson: Prisma.JsonValue | null | undefined;
  let result: Awaited<ReturnType<Flow2WorkerDeps["runStory"]>>;
  try {
    const order = await deps.db.order.findUnique({
      where: { id: data.orderId },
      select: {
        occasion: true,
        styleId: true,
        pageCount: true,
        locale: true,
        storyJson: true,
        characters: { select: { name: true, role: true, description: true } },
      },
    });
    if (!order) return;
    currentStoryJson = order.storyJson as Prisma.JsonValue | null;
    if (
      !order.storyJson ||
      typeof order.storyJson !== "object" ||
      Array.isArray(order.storyJson) ||
      order.storyJson.flowVersion !== 2 ||
      order.storyJson.revision !== data.revision ||
      order.storyJson.status !== "queued"
    ) {
      return;
    }
    if (!order.pageCount) throw new Error("pageCount is required");
    result = await deps.runStory(data.orderId, data.revision, {
      occasion: order.occasion,
      styleId: order.styleId,
      pageCount: order.pageCount,
      locale: order.locale as "ru" | "en" | "zh",
      heroes: order.characters.map((hero) => ({ name: hero.name, role: hero.role ?? "", description: hero.description ?? "" })),
      wishes: data.wishes,
    }, { providers: deps.createProviders({ explicitStart: true }) });
  } catch (error) {
    if (
      currentStoryJson === undefined ||
      currentStoryJson === null ||
      typeof currentStoryJson !== "object" ||
      Array.isArray(currentStoryJson) ||
      currentStoryJson.revision !== data.revision
    ) {
      throw error;
    }

    const storyJson = {
      title: null,
      logline: null,
      script: null,
      scriptHash: null,
      modelId: null,
      requestId: null,
      costRub: null,
      ...currentStoryJson,
      flowVersion: 2,
      status: "story_error",
      attempts: data.revision,
      revision: data.revision,
      error: error instanceof Error ? error.message.slice(0, 500) : "unknown",
    } as unknown as Prisma.InputJsonValue;
    try {
      await deps.db.order.updateMany({
        where: {
          id: data.orderId,
          storyJson: { equals: currentStoryJson as Prisma.InputJsonValue },
        },
        data: { storyJson },
      });
    } catch (persistenceError) {
      throw new AggregateError(
        [error, persistenceError],
        `${error instanceof Error ? error.message : "unknown"}; terminal-state persistence failed: ${persistenceError instanceof Error ? persistenceError.message : "unknown"}`,
      );
    }
    throw error;
  }
  if (result.status === "story_error") {
    throw new Error(result.error ?? "Story generation failed");
  }
}

async function handleCover(data: CoverJobData, deps: Flow2WorkerDeps) {
  const order = await deps.db.order.findUnique({
    where: { id: data.orderId },
    select: { previewStep: true, storyJson: true },
  });
  if (
    !order ||
    !["cover", "queued"].includes(order.previewStep ?? "") ||
    !order.storyJson ||
    typeof order.storyJson !== "object" ||
    Array.isArray(order.storyJson) ||
    order.storyJson.flowVersion !== 2 ||
    order.storyJson.status !== "story_ready"
  ) {
    return;
  }

  try {
    const result = await deps.runCover(data.orderId);
    if (result.status === "cover_error") {
      throw new Error(result.error ?? "Cover generation failed");
    }
  } catch (error) {
    try {
      await deps.db.order.updateMany({
        where: { id: data.orderId, previewStep: "cover" },
        data: { previewStep: "error", status: "DRAFT" },
      });
    } catch (persistenceError) {
      throw new AggregateError(
        [error, persistenceError],
        `${error instanceof Error ? error.message : "unknown"}; terminal-state persistence failed: ${persistenceError instanceof Error ? persistenceError.message : "unknown"}`,
      );
    }
    throw error;
  }
}

interface HandleFullOptions {
  jobId: string;
  activeFullClaims: ActiveFullGenerationClaims;
}

async function handleFull(data: FullJobData, deps: Flow2WorkerDeps, options?: HandleFullOptions) {
  if (data.flowVersion !== 2 || !data.revision || data.revision < 1) {
    console.warn("[worker] ignoring non-flow2 fullBook payload for order", data.orderId);
    return;
  }
  try {
    const result = options
      ? await deps.runFull(data.orderId, data.revision, {
        onClaim: (claim) => options.activeFullClaims.claim(options.jobId, claim),
      })
      : await deps.runFull(data.orderId, data.revision);
    if (result?.status === "interrupted") {
      throw new Error(result.reason ?? "Full generation interrupted");
    }
  } finally {
    options?.activeFullClaims.release(options.jobId);
  }
}

/**
 * Регистрирует обработчики flow2 очередей (story, cover, fullBook).
 * Вынесено для тестируемости: тесты подменяют job-функции и БД.
 */
export async function registerFlow2Handlers(
  boss: PgBoss,
  deps: Flow2WorkerDeps,
  options: { activeFullClaims?: ActiveFullGenerationClaims; logger?: StructuredLogger } = {},
) {
  const logger = options.logger ?? writeStructuredLog;
  const context = (job: { id: string; retryCount?: number }, orderId: string, operation: string, revision?: number) => ({
    orderId,
    jobId: job.id,
    operation,
    attempt: (job.retryCount ?? 0) + 1,
    ...(revision !== undefined ? { revision } : {}),
  });

  await boss.work(QUEUES.story, async ([job]) => {
    const data = job.data as StoryJobData;
    const base = context(job, data.orderId, QUEUES.story, data.revision);
    logger({ level: "info", event: "job.started", ...base });
    try {
      await handleStory(data, deps);
      logger({ level: "info", event: "job.completed", ...base });
    } catch (error) {
      logger({ level: "error", event: "job.failed", ...base, error });
      throw error;
    }
  });
  await boss.work(QUEUES.cover, async ([job]) => {
    const data = job.data as CoverJobData;
    const base = context(job, data.orderId, QUEUES.cover);
    logger({ level: "info", event: "job.started", ...base });
    try {
      await handleCover(data, deps);
      logger({ level: "info", event: "job.completed", ...base });
    } catch (error) {
      logger({ level: "error", event: "job.failed", ...base, error });
      throw error;
    }
  });
  await boss.work(QUEUES.fullBook, async ([job]) => {
    const data = job.data as FullJobData;
    const base = context(job, data.orderId, QUEUES.fullBook, data.revision);
    logger({ level: "info", event: "job.started", ...base });
    try {
      await handleFull(
        data,
        deps,
        options.activeFullClaims
          ? { jobId: job.id, activeFullClaims: options.activeFullClaims }
          : undefined,
      );
      logger({ level: "info", event: "job.completed", ...base });
    } catch (error) {
      logger({ level: "error", event: "job.failed", ...base, error });
      throw error;
    }
  });
}

export { handleStory, handleCover, handleFull };
