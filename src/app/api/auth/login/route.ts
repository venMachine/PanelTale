import { z } from "zod";
import { corsHeaders, corsPreflight, json } from "../../../../lib/draft";
import { createLoginToken, isRateLimited, normalizeEmail } from "../../../../lib/auth";
import { getMailer } from "../../../../lib/mail";
import { env } from "../../../../lib/env";

const schema = z.object({ email: z.string().email().max(254) });

/** Запрос ссылки входа. Ответ всегда нейтральный, независимо от наличия email. */
export async function POST(req: Request) {
  try {
    const { email: raw } = schema.parse(await req.json());
    const email = normalizeEmail(raw);
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    if (!isRateLimited(email, ip)) {
      const token = await createLoginToken(email);
      const url = `${env().WEB_URL}/auth/verify?token=${token}`;
      await getMailer().sendLoginLink(email, url);
    }
    return json({ ok: true }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof z.ZodError) return json({ ok: true }, 200, corsHeaders(req)); // нейтрально и при невалидном email
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
