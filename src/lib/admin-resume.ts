import { AuthError } from "./auth";
import { requireAdmin } from "./admin-auth";
import { db } from "./db";
import { corsHeaders, json } from "./draft";
import { ResumeFullComicError, resumeFullComic } from "./flow2/recovery";

type Ctx = { params: Promise<{ id: string }> };
type AdminIdentity = { id: string; email: string };
type ResumeResult = Awaited<ReturnType<typeof resumeFullComic>>;

export interface AdminResumeDeps {
  requireAdmin: (req: Request) => Promise<AdminIdentity>;
  resume: (orderId: string) => Promise<ResumeResult>;
  record: (input: { orderId: string; actor: string; note: string }) => Promise<unknown>;
}

export function createAdminResumeHandler(overrides: Partial<AdminResumeDeps> = {}) {
  const deps: AdminResumeDeps = {
    requireAdmin,
    resume: resumeFullComic,
    record: ({ orderId, actor, note }) => db.orderStatusLog.create({
      data: { orderId, status: "GENERATING", actor, note },
    }),
    ...overrides,
  };

  return async function POST(req: Request, ctx: Ctx) {
    try {
      const admin = await deps.requireAdmin(req);
      const { id } = await ctx.params;
      const result = await deps.resume(id);
      let auditRecorded = true;
      try {
        await deps.record({
          orderId: id,
          actor: admin.email,
          note: `admin resume ${result.status}: revision=${result.revision}, job=${result.jobId}`,
        });
      } catch {
        auditRecorded = false;
      }
      return json({ ...result, auditRecorded }, 200, { ...corsHeaders(req), "Cache-Control": "no-store" });
    } catch (error) {
      if (error instanceof AuthError) {
        return json({ error: error.message }, error.status, corsHeaders(req));
      }
      if (error instanceof ResumeFullComicError) {
        return json({ error: error.message, code: error.code }, error.statusCode, corsHeaders(req));
      }
      throw error;
    }
  };
}
