import { describe, expect, it, vi } from "vitest";
import { GET as healthGet } from "../src/app/api/health/route";
import { GET as liveGet } from "../src/app/api/health/live/route";
import { createReadinessHandler } from "../src/lib/readiness";

describe("health API", () => {
  it.each([
    { endpoint: "/api/health/live", handler: liveGet },
    { endpoint: "/api/health", handler: healthGet },
  ])("returns liveness without checking dependencies at $endpoint", async ({ handler }) => {
    const response = await handler();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ status: "ok" });
  });

  it("returns ready when database and storage checks pass", async () => {
    const handler = createReadinessHandler({
      checkDatabase: async () => {},
      checkStorage: async () => {},
    });

    const response = await handler();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      status: "ready",
      checks: { database: "ok", storage: "ok" },
    });
  });

  it.each([
    { databaseFails: true, storageFails: false },
    { databaseFails: false, storageFails: true },
  ])("returns 503 without dependency errors when a readiness check fails", async ({ databaseFails, storageFails }) => {
    let databaseChecked = false;
    let storageChecked = false;
    const handler = createReadinessHandler({
      checkDatabase: async () => {
        databaseChecked = true;
        if (databaseFails) throw new Error("postgresql://user:password@private-db/internal");
      },
      checkStorage: async () => {
        storageChecked = true;
        if (storageFails) throw new Error("S3_SECRET_ACCESS_KEY=super-secret");
      },
    });

    const response = await handler();
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(databaseChecked).toBe(true);
    expect(storageChecked).toBe(true);
    expect(body).toEqual({
      status: "not_ready",
      checks: {
        database: databaseFails ? "error" : "ok",
        storage: storageFails ? "error" : "ok",
      },
    });
    expect(JSON.stringify(body)).not.toContain("password");
    expect(JSON.stringify(body)).not.toContain("super-secret");
  });

  it("returns 503 when a dependency exceeds the readiness timeout", async () => {
    vi.useFakeTimers();
    try {
      const handler = createReadinessHandler({
        checkDatabase: () => new Promise<void>(() => {}),
        checkStorage: async () => {},
        timeoutMs: 1_000,
      });

      const pending = handler();
      await vi.advanceTimersByTimeAsync(1_000);
      const response = await pending;

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({
        status: "not_ready",
        checks: { database: "error", storage: "ok" },
      });
    } finally {
      vi.useRealTimers();
    }
  }, 1_000);

  it.each([{ dependencyFails: false }, { dependencyFails: true }])(
    "coalesces concurrent probes and caches the result (failure=$dependencyFails)",
    async ({ dependencyFails }) => {
      vi.useFakeTimers();
      try {
        let databaseChecks = 0;
        let storageChecks = 0;
        const handler = createReadinessHandler({
          checkDatabase: async () => {
            databaseChecks += 1;
            if (dependencyFails) throw new Error("private database error");
          },
          checkStorage: async () => {
            storageChecks += 1;
          },
        });

        const [first, concurrent] = await Promise.all([handler(), handler()]);
        const cached = await handler();

        expect(first.status).toBe(dependencyFails ? 503 : 200);
        expect(concurrent.status).toBe(first.status);
        expect(cached.status).toBe(first.status);
        expect(databaseChecks).toBe(1);
        expect(storageChecks).toBe(1);

        await vi.advanceTimersByTimeAsync(5_001);
        await handler();
        expect(databaseChecks).toBe(2);
        expect(storageChecks).toBe(2);
      } finally {
        vi.useRealTimers();
      }
    },
  );
});
