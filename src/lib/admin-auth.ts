import { AuthError, normalizeEmail, requireUser } from "./auth";
import { env } from "./env";

export function isAdminEmail(email: string, configuredEmails = env().ADMIN_EMAILS) {
  const admins = new Set(
    configuredEmails
      .split(",")
      .map(normalizeEmail)
      .filter(Boolean),
  );
  return admins.has(normalizeEmail(email));
}

export async function requireAdmin(req: Request) {
  const user = await requireUser(req);
  if (!isAdminEmail(user.email)) throw new AuthError(403, "forbidden");
  return user;
}
