import { env } from "./env";

/**
 * Yandex SmartCaptcha server-side validation.
 *
 * YANDEX_SMARTCAPTCHA_SECRET пуст → captcha skip (не требуется).
 * Иначе требуется captchaToken из JSON body POST.
 * Failure → 403 {error:'captcha_failed'}.
 */

export interface CaptchaValidationResult {
  ok: boolean;
  skipped: boolean;
}

export function isCaptchaRequired(): boolean {
  const secret = process.env.YANDEX_SMARTCAPTCHA_SECRET ?? "";
  return secret.length > 0;
}

export async function validateCaptcha(token: string | undefined | null): Promise<CaptchaValidationResult> {
  const secret = process.env.YANDEX_SMARTCAPTCHA_SECRET ?? "";
  if (!secret) return { ok: true, skipped: true };
  if (!token) return { ok: false, skipped: false };

  try {
    const params = new URLSearchParams({
      secret,
      token,
    });
    const response = await fetch("https://smartcaptcha.yandexcloud.net/validate", {
      method: "POST",
      body: params,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return { ok: false, skipped: false };
    const data = await response.json() as { status?: string };
    return { ok: data.status === "ok", skipped: false };
  } catch {
    return { ok: false, skipped: false };
  }
}
