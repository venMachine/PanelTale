import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

describe("T-08 worker error handlers", () => {
  it("has no process-listener side effects on module import", async () => {
    vi.resetModules();
    const rejections = process.listenerCount("unhandledRejection");
    const exceptions = process.listenerCount("uncaughtException");

    await import("../src/lib/worker-error-handlers");

    expect(process.listenerCount("unhandledRejection")).toBe(rejections);
    expect(process.listenerCount("uncaughtException")).toBe(exceptions);
  });

  it("logs sanitized structured rejection data, reports fatal, and uninstalls", async () => {
    const { installWorkerErrorHandlers } = await import("../src/lib/worker-error-handlers");
    const target = new EventEmitter();
    const logger = vi.fn();
    const onFatal = vi.fn();
    const uninstall = installWorkerErrorHandlers({
      target,
      logger,
      onFatal,
    });
    const secret = "sk-super-secret-value";

    target.emit(
      "unhandledRejection",
      new Error(`provider failed api_key=${secret} at https://user:password@example.test`),
      Promise.resolve(),
    );

    expect(onFatal).toHaveBeenCalledWith("worker.unhandled_rejection");
    expect(logger).toHaveBeenCalledTimes(1);
    const entry = logger.mock.calls[0]![0];
    expect(entry).toMatchObject({
      event: "worker.unhandled_rejection",
      error: { name: "Error" },
    });
    const serialized = JSON.stringify(entry);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain("password");
    expect(serialized).not.toContain("stack");
    expect(serialized).toContain("[redacted]");

    uninstall();
    expect(target.listenerCount("unhandledRejection")).toBe(0);
    expect(target.listenerCount("uncaughtException")).toBe(0);
  });

  it("redacts generic database URI userinfo and prefixed credential keys", async () => {
    const { sanitizeWorkerErrorMessage } = await import("../src/lib/worker-error-handlers");
    const secrets = [
      "fake-postgres-password",
      "fake-postgresql-password",
      "fake-access-token",
      "fake-client-secret",
      "fake-refresh-token",
      "fake-api-key",
    ];
    const message = [
      "postgres://fake-pg-user:fake-postgres-password@db.example.test/comicforge",
      "postgresql://fake-pgsql-user:fake-postgresql-password@db.example.test/comicforge",
      'access_token="fake-access-token"',
      "client_secret='fake-client-secret'",
      "refresh_token=fake-refresh-token",
      "api_key=fake-api-key",
    ].join(" ");

    const sanitized = sanitizeWorkerErrorMessage(message);

    for (const secret of secrets) expect(sanitized).not.toContain(secret);
    expect(sanitized).toContain("postgres://[redacted]@db.example.test");
    expect(sanitized).toContain("postgresql://[redacted]@db.example.test");
    expect(sanitized).toContain("access_token=[redacted]");
    expect(sanitized).toContain("client_secret=[redacted]");
    expect(sanitized).toContain("refresh_token=[redacted]");
    expect(sanitized).toContain("api_key=[redacted]");
  });

  it("handles uncaught exceptions without serializing arbitrary objects", async () => {
    const { installWorkerErrorHandlers } = await import("../src/lib/worker-error-handlers");
    const target = new EventEmitter();
    const logger = vi.fn();
    const onFatal = vi.fn();
    installWorkerErrorHandlers({ target, logger, onFatal });
    const arbitrary = { authorization: "Bearer very-secret-token", nested: { secret: "do-not-log" } };

    target.emit("uncaughtException", arbitrary);

    expect(onFatal).toHaveBeenCalledWith("worker.uncaught_exception");
    expect(JSON.stringify(logger.mock.calls[0]![0])).not.toContain("very-secret-token");
    expect(JSON.stringify(logger.mock.calls[0]![0])).not.toContain("do-not-log");
  });
});
