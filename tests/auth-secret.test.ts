import { createHash, createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

const originalSecret = process.env.AUTH_SECRET;
const originalDatabaseUrl = process.env.DATABASE_URL;

afterEach(() => {
  if (originalSecret === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = originalSecret;
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  vi.resetModules();
});

describe("development CSRF secret", () => {
  it("uses a random process-wide secret instead of the predictable pt-csrf fallback", async () => {
    process.env.AUTH_SECRET = "";
    process.env.DATABASE_URL = "postgresql://test:***@localhost:54329/test";
    vi.resetModules();
    const auth = await import("../src/lib/auth");
    const token = auth.csrfForSession("test-session");
    const legacy = createHmac("sha256", "pt-csrf")
      .update(`csrf:${createHash("sha256").update("test-session").digest("hex")}`)
      .digest("hex");
    expect(token).not.toBe(legacy);

    vi.resetModules();
    const reloaded = await import("../src/lib/auth");
    expect(reloaded.csrfForSession("test-session")).toBe(token);
  });
});
