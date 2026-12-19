import { db } from "../db";
import { createAdminEvent } from "../admin-events";
import { assertComicRevisionComplete, ComicCompletenessError } from "./completeness";

export const REVIEWER_MODEL = "recraft-v4.1-pro" as const;
export const RECRAFT_ANALYSIS_SUPPORTED = false;

export type ReviewFinding = {
  pageNumber: number;
  severity: "info" | "warning" | "critical";
  category: string;
  description: string;
  recommendation: string;
};

export interface ComicReviewProvider {
  review(input: { orderId: string; revision: number; pageKeys: string[] }): Promise<{
    findings: ReviewFinding[];
    uncheckedPages: number[];
    requestId?: string;
    costRub?: number;
  }>;
}

export function getRecraftReviewProvider(): ComicReviewProvider | null {
  return null;
}

export async function runComicReview(orderId: string, revision: number, options: { provider?: ComicReviewProvider } = {}) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { pages: true } });
  if (!order || order.status !== "READY") return { status: "not_ready" as const };
  try {
    await assertComicRevisionComplete(orderId, revision);
  } catch (error) {
    if (error instanceof ComicCompletenessError) return { status: "incomplete" as const, reason: error.message };
    throw error;
  }

  const provider = options.provider ?? getRecraftReviewProvider();
  if (!RECRAFT_ANALYSIS_SUPPORTED && !options.provider) {
    await db.review.upsert({
      where: { orderId_revision: { orderId, revision } },
      create: { orderId, revision, reviewerModel: REVIEWER_MODEL, status: "unsupported", errorReason: "Recraft API returns images only and has no analytical text review endpoint" },
      update: { status: "unsupported", errorReason: "Recraft API returns images only and has no analytical text review endpoint", findingsJson: undefined },
    });
    await createAdminEvent({ orderId, revision, eventType: "review_failed", modelId: REVIEWER_MODEL, reason: "Analytical image review is unsupported by Recraft API" });
    return { status: "unsupported" as const };
  }

  await createAdminEvent({ orderId, revision, eventType: "review_started", modelId: REVIEWER_MODEL, reason: "Review requested" });
  try {
    const result = await provider!.review({
      orderId,
      revision,
      pageKeys: order.pages.slice().sort((a, b) => a.number - b.number).map((page) => page.renderKey).filter((key): key is string => Boolean(key)),
    });
    await db.review.upsert({
      where: { orderId_revision: { orderId, revision } },
      create: {
        orderId,
        revision,
        reviewerModel: REVIEWER_MODEL,
        status: "completed",
        findingsJson: result.findings,
        requestId: result.requestId,
        costRub: result.costRub,
        uncheckedPagesJson: result.uncheckedPages,
      },
      update: {
        status: "completed",
        findingsJson: result.findings,
        requestId: result.requestId,
        costRub: result.costRub,
        uncheckedPagesJson: result.uncheckedPages,
        errorReason: null,
      },
    });
    await createAdminEvent({ orderId, revision, eventType: "review_completed", modelId: REVIEWER_MODEL, reason: `findings=${result.findings.length}, unchecked=${result.uncheckedPages.length}` });
    return { status: "completed" as const, findings: result.findings };
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 500) : "unknown";
    await db.review.upsert({
      where: { orderId_revision: { orderId, revision } },
      create: { orderId, revision, reviewerModel: REVIEWER_MODEL, status: "failed", errorReason: reason },
      update: { status: "failed", errorReason: reason },
    });
    await createAdminEvent({ orderId, revision, eventType: "review_failed", modelId: REVIEWER_MODEL, reason });
    return { status: "failed" as const, reason };
  }
}
