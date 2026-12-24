import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "./db";
import { env } from "./env";
import { fileUrl } from "./filetoken";
import { OCCASIONS } from "../occasions";
import { isAllowedPageCount } from "../config/book";
import { isStyleId } from "../styles/registry";

/**
 * Серверный черновик мастера = Order в статусе DRAFT.
 * Гостевой доступ — по Order.guestToken (32 байта, передаётся заголовком x-draft-token).
 * Токен не логируем и наружу не отдаём никому, кроме владельца черновика.
 */

const LOCALES = ["ru", "en", "zh"] as const;
const STEPS = ["occasion", "style", "heroes", "story", "preview"] as const;
const OCCASION_IDS = new Set(OCCASIONS.map((o) => o.id));

const heroSchema = z.object({
  position: z.number().int().min(0).max(2),
  name: z.string().max(80),
  role: z.string().max(80).default(""),
  description: z.string().max(2000).default(""),
});

// Статусы, в которых заказ ещё можно редактировать (до оформления и оплаты)
export const EDITABLE_STATUSES = new Set(["DRAFT", "PREVIEW_QUEUED", "PREVIEW_READY"]);

export const draftPatchSchema = z
  .object({
    title: z.string().max(120).optional(),
    locale: z.enum(LOCALES).optional(),
    occasion: z.string().optional(),
    styleId: z.string().optional(),
    pageCount: z.number().int().optional(),
    productKind: z.enum(["DIGITAL", "PRINT"]).optional(),
    currentStep: z.enum(STEPS).optional(),
    storyAnswers: z.record(z.string(), z.string().max(4000)).optional(),
    scenes: z.array(z.string().max(1000)).max(12).optional(),
    dedication: z
      .object({
        to: z.string().max(120).default(""),
        from: z.string().max(120).default(""),
        date: z.string().max(20).default(""),
        text: z.string().max(2000).default(""),
      })
      .optional(),
    consent: z.boolean().optional(),
    heroes: z.array(heroSchema).max(3).optional(),
    ifMatchUpdatedAt: z.string().max(40).optional(), // optimistic lock кабинета
  })
  .strict();

export type DraftPatch = z.infer<typeof draftPatchSchema>;

export class DraftError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const MAX_SAVED_DRAFTS = 3;

export async function assertSavedDraftCapacity(
  userId: string,
  client: Pick<Prisma.TransactionClient, "order"> = db,
): Promise<void> {
  const count = await client.order.count({
    where: {
      userId,
      status: "DRAFT",
      storyJson: { path: ["status"], equals: "story_ready" },
    },
  });
  if (count >= MAX_SAVED_DRAFTS) throw new DraftError(429, "saved draft limit reached");
}

/** Готовый или активно создающийся flow2-сюжет замораживает содержимое заказа. */
export function assertDraftContentEditable(order: { storyJson?: unknown }) {
  const story = order.storyJson as { flowVersion?: number; status?: string } | null | undefined;
  if (story?.flowVersion !== 2) return;
  if (["queued", "checking_model", "writing_story", "building_panels", "saving"].includes(story.status ?? "")) {
    throw new DraftError(409, "story generation is active; content edits are locked");
  }
  if (story.status === "story_ready") {
    throw new DraftError(409, "order is locked after story generation");
  }
}

export function validateConfig(input: { locale: string; occasion: string; styleId: string; pageCount?: number; productKind?: "DIGITAL" | "PRINT" }) {
  if (!OCCASION_IDS.has(input.occasion)) throw new DraftError(400, "unknown occasion");
  if (!isStyleId(input.styleId)) throw new DraftError(400, "unknown style");
  if (input.pageCount !== undefined && !isAllowedPageCount(input.styleId, input.pageCount)) {
    throw new DraftError(400, "pageCount not allowed for style");
  }
  if (input.productKind === "PRINT" && !env().PRINT_ENABLED) {
    throw new DraftError(400, "print is disabled");
  }
  if (input.productKind === "PRINT" && input.locale !== "ru") {
    throw new DraftError(400, "print is available for ru locale only");
  }
}

export function newGuestToken() {
  return randomBytes(32).toString("hex");
}

/** Читает черновик и проверяет доступ: guestToken либо сессия владельца. Чужой — 404, не раскрываем существование. */
export async function requireDraft(id: string, req: Request) {
  const order = await db.order.findUnique({ where: { id }, include: { characters: true, consents: true } });
  if (!order) throw new DraftError(404, "draft not found");
  const token = req.headers.get("x-draft-token") ?? new URL(req.url).searchParams.get("t") ?? "";
  if (token && token === order.guestToken) return order;
  // Сессия владельца — основной доступ после привязки (guestToken при этом ротируется).
  const { checkCsrf, getSessionUser } = await import("./auth");
  const user = await getSessionUser(req);
  if (user && order.userId === user.id) {
    if (!checkCsrf(req)) throw new DraftError(403, "bad csrf token");
    return order;
  }
  throw new DraftError(404, "draft not found");
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, { status, headers });
}

/**
 * CORS для локальной разработки: Nuxt (3000/3210) → Next API (3100).
 * Разрешаем только localhost-источники; в проде frontend и API на одном origin.
 */
export function corsHeaders(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return {} as Record<string, string>;
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "access-control-allow-headers": "content-type, x-draft-token, x-pt-csrf",
    "access-control-allow-credentials": "true",
    "access-control-max-age": "600",
    vary: "origin",
  };
}

export function corsPreflight(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

import { createHash } from "node:crypto";

/** Снимок данных, из которых собрано preview. Изменение → preview устарело. */
export function previewInputHashOf(order: {
  title?: string | null;
  styleId: string;
  occasion: string;
  dedicationTo: string | null;
  dedicationFrom: string | null;
  dedicationText: string | null;
  giftDate: Date | null;
  storyAnswers: unknown;
  characters: Array<{ position: number; name: string; role: string | null; description: string | null; photoKeys: string[] }>;
}) {
  const story = (order.storyAnswers ?? {}) as Record<string, unknown>;
  const payload = {
    title: order.title ?? "",
    styleId: order.styleId,
    occasion: order.occasion,
    heroes: order.characters
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((c) => [c.position, c.name, c.role ?? "", c.description ?? "", c.photoKeys]),
    story,
    dedication: [order.dedicationTo ?? "", order.dedicationFrom ?? "", order.dedicationText ?? "", order.giftDate?.toISOString() ?? ""],
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function previewStale(order: { previewStep: string | null; previewInputHash: string | null } & Parameters<typeof previewInputHashOf>[0]) {
  return order.previewStep === "ready" && !!order.previewInputHash && previewInputHashOf(order) !== order.previewInputHash;
}

export function serializeDraft(order: {
  id: string;
  updatedAt: Date;
  title?: string | null;
  locale: string;
  occasion: string;
  styleId: string;
  productKind: string | null;
  pageCount: number | null;
  currentStep: string | null;
  storyAnswers: unknown;
  dedicationTo: string | null;
  dedicationFrom: string | null;
  dedicationText: string | null;
  giftDate: Date | null;
  characters: Array<{ position: number; name: string; role: string | null; description: string | null; photoKeys: string[] }>;
  consents: Array<{ kind: string }>;
}) {
  const story = (order.storyAnswers ?? {}) as Record<string, unknown>;
  return {
    id: order.id,
    updatedAt: order.updatedAt.toISOString(),
    title: order.title ?? null,
    locale: order.locale,
    occasion: order.occasion,
    styleId: order.styleId,
    productKind: order.productKind,
    pageCount: order.pageCount,
    currentStep: order.currentStep,
    story: {
      meeting: String(story.meeting ?? ""),
      likes: String(story.likes ?? ""),
      funny: String(story.funny ?? ""),
    },
    scenes: Array.isArray(story.scenes) ? (story.scenes as string[]) : [],
    dedication: {
      to: order.dedicationTo ?? "",
      from: order.dedicationFrom ?? "",
      date: order.giftDate ? order.giftDate.toISOString().slice(0, 10) : "",
      text: order.dedicationText ?? "",
    },
    consent: order.consents.some((c) => c.kind === "photo_processing"),
    heroes: order.characters
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((c) => ({
        position: c.position,
        name: c.name,
        relation: c.role ?? "",
        appearance: c.description ?? "",
        photos: c.photoKeys.map((key, slot) => ({ slot, key, url: fileUrl(order.id, key) })),
      })),
  };
}
