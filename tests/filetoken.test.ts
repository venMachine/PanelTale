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

describe("подпись файлов в Next dev", () => {
  it("проверяет URL после перезагрузки модулей роутов с пустым AUTH_SECRET", async () => {
    process.env.AUTH_SECRET = "";
    process.env.DATABASE_URL = "postgresql://test:test@localhost:54329/test";
    vi.resetModules();
    const signer = await import("../src/lib/filetoken");
    const orderId = "order-dev";
    const key = "orders/order-dev/photos/0/0-v1234abcd.jpg";
    const { expires, signature } = signer.signFileToken(orderId, key);

    vi.resetModules();
    const verifier = await import("../src/lib/filetoken");
    expect(verifier.verifyFileToken(orderId, key, expires, signature)).toBe(true);
  });
});
