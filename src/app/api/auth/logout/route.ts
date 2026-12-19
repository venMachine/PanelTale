import { clearSessionCookie, destroySession } from "../../../../lib/auth";
import { corsHeaders, corsPreflight, json } from "../../../../lib/draft";

export async function POST(req: Request) {
  await destroySession(req);
  return json({ ok: true }, 200, { ...corsHeaders(req), "set-cookie": clearSessionCookie() });
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
