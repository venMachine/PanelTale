import { handleCheckout } from "../../../../../lib/flow2/checkout-handler";
import { corsPreflight } from "../../../../../lib/draft";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  return handleCheckout(req, ctx);
}

export function OPTIONS(req: Request): Response {
  return corsPreflight(req);
}
