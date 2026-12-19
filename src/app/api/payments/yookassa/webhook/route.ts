import { handleWebhook } from "../../../../../lib/flow2/webhook-handler";

export async function POST(req: Request): Promise<Response> {
  return handleWebhook(req);
}
