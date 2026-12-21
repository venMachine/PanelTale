import type PgBoss from "pg-boss";
import type { PrismaClient } from "@prisma/client";
import { QUEUES } from "../queue";
import { runFlow2StoryJob } from "./runner";
import { runFlow2CoverJob } from "./cover-job";
import { runFlow2FullJob } from "./full-job";
import { createFlow2Providers } from "./providers";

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
  const order = await deps.db.order.findUniqueOrThrow({
    where: { id: data.orderId },
    select: {
      occasion: true,
      styleId: true,
      pageCount: true,
      locale: true,
      characters: { select: { name: true, role: true, description: true } },
    },
  });
  if (!order.pageCount) throw new Error("pageCount is required");
  await deps.runStory(data.orderId, data.revision, {
    occasion: order.occasion,
    styleId: order.styleId,
    pageCount: order.pageCount,
    locale: order.locale as "ru" | "en" | "zh",
    heroes: order.characters.map((hero) => ({ name: hero.name, role: hero.role ?? "", description: hero.description ?? "" })),
    wishes: data.wishes,
  }, { providers: deps.createProviders({ explicitStart: true }) });
}

async function handleCover(data: CoverJobData, deps: Flow2WorkerDeps) {
  try {
    await deps.runCover(data.orderId);
  } catch (error) {
    await deps.db.order.updateMany({
      where: { id: data.orderId, previewStep: "cover" },
      data: { previewStep: "error", status: "DRAFT" },
    }).catch(() => {});
    throw error;
  }
}

async function handleFull(data: FullJobData, deps: Flow2WorkerDeps) {
  if (data.flowVersion !== 2 || !data.revision || data.revision < 1) {
    console.warn("[worker] ignoring non-flow2 fullBook payload for order", data.orderId);
    return;
  }
  await deps.runFull(data.orderId, data.revision);
}

/**
 * Регистрирует обработчики flow2 очередей (story, cover, fullBook).
 * Вынесено для тестируемости: тесты подменяют job-функции и БД.
 */
export async function registerFlow2Handlers(boss: PgBoss, deps: Flow2WorkerDeps) {
  await boss.work(QUEUES.story, async ([job]) => {
    try {
      await handleStory(job.data as StoryJobData, deps);
    } catch (err) {
      console.error("[worker] flow2 story failed:", err instanceof Error ? err.message.slice(0, 120) : err);
    }
  });
  await boss.work(QUEUES.cover, async ([job]) => {
    try {
      await handleCover(job.data as CoverJobData, deps);
    } catch (err) {
      console.error("[worker] flow2 cover failed:", err instanceof Error ? err.message.slice(0, 120) : err);
    }
  });
  await boss.work(QUEUES.fullBook, async ([job]) => {
    try {
      await handleFull(job.data as FullJobData, deps);
    } catch (err) {
      console.error("[worker] flow2 full failed:", err instanceof Error ? err.message.slice(0, 120) : err);
    }
  });
}

export { handleStory, handleCover, handleFull };
