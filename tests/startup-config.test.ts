import { afterEach, describe, expect, it, vi } from "vitest";

const originalEnvironment = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnvironment)) delete process.env[key];
  }
  Object.assign(process.env, originalEnvironment);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("server startup configuration", () => {
  it("terminates the Node.js process on incomplete production configuration", async () => {
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("DATABASE_URL", "postgresql://paneltale:test@db.internal:5432/paneltale");
    delete process.env.AUTH_SECRET;
    vi.resetModules();

    const instrumentation = await import("../src/instrumentation");
    await instrumentation.register();
    expect(exit).toHaveBeenCalledWith(1);
  });
});
