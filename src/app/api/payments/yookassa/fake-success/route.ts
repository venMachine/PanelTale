import { getFakeYooKassaProvider } from "../../../../../lib/flow2/yookassa";
import { json } from "../../../../../lib/draft";
import { fakePaymentsAllowed } from "../../../../../lib/env";

export async function POST(req: Request) {
  if (!fakePaymentsAllowed()) return json({ error: "not found" }, 404);
  const body = await req.json().catch(() => null) as { externalId?: string } | null;
  if (!body?.externalId) return json({ error: "externalId is required" }, 400);
  getFakeYooKassaProvider().simulateSuccess(body.externalId);
  return json({ ok: true });
}
