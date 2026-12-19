import { AuthError, csrfForSession, requireUser } from "../../../../lib/auth";
import { corsHeaders, corsPreflight, json } from "../../../../lib/draft";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const cookie = req.headers.get("cookie") ?? "";
    const token = cookie.match(/(?:^|;\s*)pt_session=([^;]+)/)?.[1] ?? "";
    return json({ email: user.email, csrfToken: csrfForSession(token) }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
