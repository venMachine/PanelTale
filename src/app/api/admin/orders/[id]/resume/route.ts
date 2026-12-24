import { createAdminResumeHandler } from "../../../../../../lib/admin-resume";
import { corsPreflight } from "../../../../../../lib/draft";

export const POST = createAdminResumeHandler();

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
