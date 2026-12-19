import { createHash } from "node:crypto";
import { db } from "../../../../../lib/db";
import { corsHeaders, corsPreflight, DraftError, json, requireDraft } from "../../../../../lib/draft";
import { fileUrl } from "../../../../../lib/filetoken";
import { previewStale } from "../../../../../lib/draft";
import { enqueue, QUEUES } from "../../../../../lib/queue";
import { isCaptchaRequired, validateCaptcha } from "../../../../../lib/captcha";

type Ctx = { params: Promise<{ id: string }> };

function extractIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "unknown";
}

function ipSubject(ip: string): string {
  return `ip:${ip}`;
}

function userSubject(userId: string): string {
  return `user:${userId}`;
}

function subjectHash(subject: string): number {
  const hash = createHash("md5").update(subject).digest("hex").slice(0, 8);
  return parseInt(hash, 16) & 0x7fffffff;
}

const QUOTA_WINDOW_DAYS = 30;

function quotaLimit(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

async function withTransactionRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await operation();
    } catch (error) {
      const retryable = typeof error === "object" && error !== null && "code" in error && error.code === "P2034";
      if (!retryable || attempt === 3) throw error;
    }
  }
  throw new Error("preview transaction retry exhausted");
}

/** Старт бесплатного предпросмотра. Идемпотентно: активное задание не дублируется. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);

    // Captcha check
    if (isCaptchaRequired()) {
      let body: { captchaToken?: string } | null = null;
      try {
        body = await req.clone().json() as { captchaToken?: string };
      } catch {
        // body may be empty
      }
      const captchaResult = await validateCaptcha(body?.captchaToken);
      if (!captchaResult.ok) {
        return json({ error: "captcha_failed" }, 403, corsHeaders(req));
      }
    }

    const story = order.storyJson as { flowVersion?: number; status?: string; scriptHash?: string } | null;
    if (story?.flowVersion === 2) {
      if (story.status !== "story_ready") throw new DraftError(409, "story not ready");

      // Idempotent: already ready or queued
      if (order.previewStep === "ready") return json({ status: "ready" }, 200, corsHeaders(req));
      if (["cover", "queued"].includes(order.previewStep ?? "")) return json({ status: "queued" }, 200, corsHeaders(req));

      // Quota check
      const ip = extractIp(req);
      const subjects: string[] = [ipSubject(ip)];
      if (order.userId) subjects.push(userSubject(order.userId));

      const since = new Date(Date.now() - QUOTA_WINDOW_DAYS * 24 * 60 * 60 * 1000);
      const ipLimit = quotaLimit(process.env.PREVIEW_QUOTA_IP_PER_MONTH, 2);
      const userLimit = quotaLimit(process.env.PREVIEW_QUOTA_USER_PER_MONTH, 3);

      const sortedSubjects = [...subjects].sort();

      const isPg = process.env.DATABASE_URL?.includes("postgresql") ?? false;

      // Transaction with advisory locks (PostgreSQL only)
      const result = await withTransactionRetry(() => db.$transaction(async (tx) => {
        if (isPg) {
          for (const subject of sortedSubjects) {
            const lockKey = subjectHash(subject);
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;
          }
        }

        const current = await tx.order.findUniqueOrThrow({
          where: { id: order.id },
          select: { previewStep: true },
        });
        if (current.previewStep === "ready" || ["cover", "queued"].includes(current.previewStep ?? "")) {
          return { quotaExceeded: false, alreadyStep: current.previewStep };
        }

        // Check quota for each subject
        for (const subject of sortedSubjects) {
          const limit = subject.startsWith("user:") ? userLimit : ipLimit;
          const count = await tx.previewQuota.count({
            where: { subject, createdAt: { gte: since } },
          });
          if (count >= limit) {
            return { quotaExceeded: true, alreadyStep: null, subject };
          }
        }

        // Update order status
        await tx.order.update({ where: { id: order.id }, data: { previewStep: "cover", status: "PREVIEW_QUEUED" } });

        // Enqueue
        await enqueue(QUEUES.cover, { orderId: order.id }, { singletonKey: `flow2-cover:${order.id}:${story.scriptHash ?? order.previewRevision + 1}`, retryLimit: 0 });

        // Create quota records AFTER successful enqueue
        for (const subject of sortedSubjects) {
          await tx.previewQuota.create({ data: { subject } });
        }

        return { quotaExceeded: false, alreadyStep: null };
      }, {
        isolationLevel: isPg ? "Serializable" : undefined,
      }));

      if (result.quotaExceeded) {
        return json({ error: "preview_quota_exceeded" }, 429, corsHeaders(req));
      }
      if (result.alreadyStep) {
        return json({ status: result.alreadyStep === "ready" ? "ready" : "queued" }, 200, corsHeaders(req));
      }

      return json({ status: "queued" }, 202, corsHeaders(req));
    }
    return json({ error: "legacy preview is no longer supported; complete the flow2 story first" }, 409, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) {
      if (err.status === 409) return json({ status: "queued" }, 200, corsHeaders(req));
      return json({ error: err.message }, err.status, corsHeaders(req));
    }
    throw err;
  }
}

/** Статус предпросмотра и подписанные URL результата. */
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    const step = order.previewStep ?? "not_started";
    const coverKey = order.coverKey ?? `orders/${order.id}/full/r${Math.max(order.previewDisplayRevision ?? order.previewRevision, 1)}/page-0.png`;
    const lastGeneration = await db.generation.findFirst({ where: { orderId: order.id }, orderBy: { createdAt: "desc" }, select: { requestMeta: true } });
    return json({
      status: step,
      revision: order.previewRevision,
      stale: previewStale(order),
      provider: typeof (lastGeneration?.requestMeta as { requestId?: string } | null)?.requestId === "string" && (lastGeneration!.requestMeta as { requestId: string }).requestId.startsWith("fake-") ? "test" : "live",
      coverUrl: step === "ready" ? fileUrl(order.id, coverKey) : null,
      pageUrl: null,
    }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
