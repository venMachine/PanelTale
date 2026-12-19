import { db } from "../db";
import { enqueue, QUEUES } from "../queue";
import { runFullComicJob, type FullComicGenerator } from "./full-comic";
import { runComicReview, type ComicReviewProvider } from "./review";
import { typesetComicRevision } from "./typesetting";
import type { AvailabilityChecker } from "./availability";
import type { ComicScriptWriter } from "./script-writer";

export type FullComicJobData = {
  orderId: string;
  revision?: number;
  mode?: "start" | "resume";
  flowVersion?: 2;
};

export type FullComicWorkerDependencies = {
  generator: FullComicGenerator;
  scriptWriter?: ComicScriptWriter;
  availability?: AvailabilityChecker;
  reviewProvider?: ComicReviewProvider;
  typeset?: typeof typesetComicRevision;
  skipReview?: boolean;
};

export async function enqueueFullComic(data: FullComicJobData) {
  const revision = data.revision ?? "current";
  const mode = data.mode ?? "start";
  return enqueue(QUEUES.fullBook, data, {
    singletonKey: `full:${data.orderId}:${revision}:${mode}`,
    retryLimit: 0,
  });
}

async function reviewOnce(orderId: string, revision: number, dependencies: FullComicWorkerDependencies) {
  if (dependencies.skipReview) return { status: "skipped" as const };
  const existing = await db.review.findUnique({ where: { orderId_revision: { orderId, revision } } });
  if (existing) return { status: "already_reviewed" as const, reviewStatus: existing.status };
  const result = await runComicReview(orderId, revision, { provider: dependencies.reviewProvider });
  return { status: "reviewed" as const, reviewStatus: result.status };
}

async function completeTypesetting(orderId: string, revision: number, dependencies: FullComicWorkerDependencies) {
  try {
    await (dependencies.typeset?.(orderId, revision) ?? typesetComicRevision(orderId, revision));
    await db.$transaction([
      db.comicRevision.update({ where: { orderId_revision: { orderId, revision } }, data: { status: "ready", errorReason: null } }),
      db.order.update({ where: { id: orderId }, data: { status: "READY" } }),
    ]);
    return reviewOnce(orderId, revision, dependencies);
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 500) : "typesetting_failed";
    await db.comicRevision.update({
      where: { orderId_revision: { orderId, revision } },
      data: { status: "typesetting_failed", errorReason: reason },
    }).catch(() => {});
    throw error;
  }
}

export async function handleFullComicJob(data: FullComicJobData, dependencies: FullComicWorkerDependencies) {
  const order = await db.order.findUnique({ where: { id: data.orderId } });
  if (!order) throw new Error("order not found");
  const latest = await db.comicRevision.findFirst({ where: { orderId: data.orderId }, orderBy: { revision: "desc" } });
  const revisionNumber = data.revision ?? latest?.revision ?? 1;
  const existing = data.revision ? await db.comicRevision.findUnique({ where: { orderId_revision: { orderId: data.orderId, revision: revisionNumber } } }) : latest;
  const mode = data.mode ?? "start";

  if (mode === "resume") {
    if (!data.revision || !existing || existing.status !== "interrupted") return { status: "invalid_resume" as const, revision: revisionNumber };
    const locked = await db.comicRevision.updateMany({
      where: { orderId: data.orderId, revision: revisionNumber, status: "interrupted" },
      data: { status: "running" },
    });
    if (locked.count !== 1) return { status: "already_running" as const, revision: revisionNumber };
  } else {
    if (existing?.status === "ready" && order.status === "READY") {
      const review = await reviewOnce(data.orderId, revisionNumber, dependencies);
      return { status: "already_complete" as const, revision: revisionNumber, review };
    }
    if (existing && ["ready", "typesetting_failed"].includes(existing.status) && order.status !== "READY") {
      const review = await completeTypesetting(data.orderId, revisionNumber, dependencies);
      return { status: "ready" as const, revision: revisionNumber, modelId: existing.modelId, review };
    }
    if (existing?.status === "running") return { status: "already_running" as const, revision: revisionNumber };
    if (existing?.status === "interrupted") return { status: "interrupted" as const, revision: revisionNumber };
  }

  const previousStatus = order.status;
  let orderLocked = false;
  if (mode !== "resume" && order.status !== "READY") {
    const locked = await db.order.updateMany({
      where: { id: data.orderId, status: { not: "GENERATING" } },
      data: { status: "GENERATING" },
    });
    if (locked.count !== 1) return { status: "already_running" as const, revision: revisionNumber };
    orderLocked = true;
  }

  try {
    const result = await runFullComicJob(data.orderId, {
      generator: dependencies.generator,
      scriptWriter: dependencies.scriptWriter,
      availability: dependencies.availability,
      deferOrderReady: true,
      ...(mode === "resume" ? { revision: revisionNumber } : {}),
    });
    if (result.status === "stopped" && orderLocked) {
      await db.order.update({ where: { id: data.orderId }, data: { status: previousStatus } });
      return result;
    }
    if (result.status === "ready") {
      const review = await completeTypesetting(data.orderId, result.revision, dependencies);
      return { ...result, review };
    }
    return result;
  } catch (error) {
    if (orderLocked) await db.order.update({ where: { id: data.orderId }, data: { status: previousStatus } }).catch(() => {});
    throw error;
  }
}
