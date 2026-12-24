import { Prisma } from "@prisma/client";
import { z } from "zod";
import { checkCsrf, getSessionUser } from "../../../lib/auth";
import { db } from "../../../lib/db";
import { corsHeaders, corsPreflight, DraftError, json, newGuestToken, serializeDraft, validateConfig, assertSavedDraftCapacity } from "../../../lib/draft";
import { extractClientIp } from "../../../lib/client-ip";
import { consumeRollingQuota, ipSubject, readQuotaLimit } from "../../../lib/quota";

const createSchema = z.object({
  locale: z.enum(["ru", "en", "zh"]),
  occasion: z.string(),
  styleId: z.string(),
  pageCount: z.number().int().optional(),
  productKind: z.enum(["DIGITAL", "PRINT"]).optional(),
});

export async function POST(req: Request) {
  try {
    const body = createSchema.parse(await req.json());
    validateConfig(body);

    // Авторизованный пользователь: заказ сразу привязываем к аккаунту,
    // отдельный гостевой заказ не создаём. Без валидного CSRF — 403.
    const user = await getSessionUser(req);
    if (user) {
      if (!checkCsrf(req)) return json({ error: "bad csrf token" }, 403, corsHeaders(req));
      await assertSavedDraftCapacity(user.id);

      // Повторный клик «Создать комикс» не плодит дубликаты:
      // незавершённый черновик возвращаем вместо создания нового.
      const existing = await db.order.findFirst({
        where: { userId: user.id, status: "DRAFT", storyJson: { equals: Prisma.DbNull } },
        orderBy: { updatedAt: "desc" },
        include: { characters: true, consents: true },
      });
      if (existing) {
        return json({ id: existing.id, token: existing.guestToken, draft: serializeDraft(existing), reused: true }, 200, corsHeaders(req));
      }
    }

    const clientIp = extractClientIp(req);
    const order = await db.$transaction(async (tx) => {
      if (!user) {
        const limit = readQuotaLimit(process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH, 3);
        await consumeRollingQuota(
          tx,
          "GuestDraftQuota",
          [{ subject: ipSubject(clientIp), limit }],
          new Date(),
          "guest draft limit reached",
        );
      }

      return tx.order.create({
        data: {
          guestToken: newGuestToken(),
          userId: user?.id ?? null,
          clientIp,
          status: "DRAFT",
          locale: body.locale,
          dialogLocale: body.locale,
          occasion: body.occasion,
          styleId: body.styleId,
          productKind: body.productKind ?? "DIGITAL",
          pageCount: body.pageCount ?? null,
          currentStep: "occasion",
        },
        include: { characters: true, consents: true },
      });
    });
    return json({ id: order.id, token: order.guestToken, draft: serializeDraft(order) }, 201, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    if (err instanceof z.ZodError) return json({ error: "invalid body" }, 400, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
