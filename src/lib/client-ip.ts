import { isIP } from "node:net";

/**
 * Returns only an IP supplied by the trusted reverse proxy.
 * Raw forwarding headers are ignored unless TRUSTED_CLIENT_IP_HEADER names a
 * single header that nginx overwrites on every request.
 */
export function extractClientIp(req: Request, source: NodeJS.ProcessEnv | { TRUSTED_CLIENT_IP_HEADER?: string } = process.env): string {
  const header = source.TRUSTED_CLIENT_IP_HEADER?.trim().toLowerCase();
  if (!header) return "unknown";
  const value = req.headers.get(header)?.trim();
  return value && !value.includes(",") && isIP(value) ? value : "unknown";
}
