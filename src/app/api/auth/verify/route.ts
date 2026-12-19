import { z } from "zod";
import { AuthError, csrfForSession, sessionCookie, verifyLoginToken } from "../../../../lib/auth";
import { corsHeaders, corsPreflight, json } from "../../../../lib/draft";

const schema = z.object({ token: z.string().min(32).max(128) });

const SESSION_MAX_AGE = 30 * 24 * 60 * 60;

export async function POST(req: Request) {
  try {
    const { token } = schema.parse(await req.json());
    const { user, sessionToken } = await verifyLoginToken(token);
    return json(
      { ok: true, email: user.email, csrfToken: csrfForSession(sessionToken) },
      200,
      { ...corsHeaders(req), "set-cookie": sessionCookie(sessionToken, SESSION_MAX_AGE) },
    );
  } catch (err) {
    if (err instanceof AuthError) return json({ ok: false, error: err.message }, err.status, corsHeaders(req));
    if (err instanceof z.ZodError) return json({ ok: false, error: "invalid body" }, 400, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
