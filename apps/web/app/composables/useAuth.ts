export function useAuth() {
  const config = useRuntimeConfig();
  const apiBase = (config.public.apiBase as string) || "";
  const email = useState<string | null>("auth-email", () => null);
  const csrfToken = useState<string>("auth-csrf", () => "");
  const checked = useState<boolean>("auth-checked", () => false);

  async function refreshMe() {
    try {
      const res = await fetch(`${apiBase}/api/account/me`, { credentials: "include" });
      if (!res.ok) {
        email.value = null;
        csrfToken.value = "";
        checked.value = true;
        return null;
      }
      const data = (await res.json()) as { email: string; csrfToken: string };
      email.value = data.email;
      csrfToken.value = data.csrfToken;
      checked.value = true;
      return data;
    } catch {
      checked.value = true;
      return null;
    }
  }

  async function apiFetch(path: string, options: RequestInit = {}) {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      ...(csrfToken.value ? { "x-pt-csrf": csrfToken.value } : {}),
      ...(options.headers as Record<string, string>),
    };
    return fetch(`${apiBase}${path}`, { credentials: "include", ...options, headers });
  }

  async function login(emailValue: string) {
    return fetch(`${apiBase}/api/auth/login`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: emailValue }),
    });
  }

  async function verify(token: string) {
    return fetch(`${apiBase}/api/auth/verify`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
  }

  async function logout() {
    await apiFetch("/api/auth/logout", { method: "POST", body: "{}" });
    email.value = null;
    csrfToken.value = "";
  }

  async function claimDraft(draftId: string, guestToken: string) {
    return apiFetch("/api/account/claim", { method: "POST", body: JSON.stringify({ draftId, guestToken }) });
  }

  return { email, csrfToken, checked, refreshMe, apiFetch, login, verify, logout, claimDraft };
}
