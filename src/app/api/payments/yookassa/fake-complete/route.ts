import { handleFakeComplete } from "../../../../../lib/flow2/fake-complete-handler";

export async function GET(req: Request): Promise<Response> {
  return handleFakeComplete(req);
}
