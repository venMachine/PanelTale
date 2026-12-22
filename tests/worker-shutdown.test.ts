import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const outboxController = { stop: vi.fn() };
  return {
    lifecycleStop: vi.fn(),
    outboxController,
    startOutboxRelay: vi.fn(),
    lifecycleControllers: [] as unknown[],
  };
});

vi.mock("../src/lib/queue", () => ({
  getBoss: vi.fn(async () => ({ stop: vi.fn() })),
  QUEUES: { story: "book.story", cover: "book.cover", fullBook: "book.full" },
}));
vi.mock("../src/lib/db", () => ({ db: {} }));
vi.mock("../src/lib/job-outbox", () => ({
  flushJobOutbox: vi.fn(),
  startJobOutboxRelay: mocks.startOutboxRelay,
}));
vi.mock("../src/lib/flow2/worker-handlers", () => ({
  registerFlow2Handlers: vi.fn(async () => {}),
}));
vi.mock("../src/lib/flow2/runner", () => ({ runFlow2StoryJob: vi.fn() }));
vi.mock("../src/lib/flow2/cover-job", () => ({ runFlow2CoverJob: vi.fn() }));
vi.mock("../src/lib/flow2/full-job", () => ({ runFlow2FullJob: vi.fn() }));
vi.mock("../src/lib/flow2/providers", () => ({ createFlow2Providers: vi.fn() }));
vi.mock("../src/lib/admin-events", () => ({
  createTelegramAdapter: vi.fn(() => ({})),
  deliverPendingAdminEvents: vi.fn(async () => ({ failed: 0 })),
}));
vi.mock("../src/lib/env", () => ({
  env: vi.fn(() => ({ WORKER_SHUTDOWN_TIMEOUT_MS: 1000 })),
}));
vi.mock("../src/lib/flow2/webhook-handler", () => ({
  reconcilePendingPayments: vi.fn(),
  schedulePaymentReconciliation: vi.fn(() => ({ stop: vi.fn() })),
}));
vi.mock("../src/lib/flow2/recovery", () => ({
  reconcileStaleOrders: vi.fn(),
  startStaleOrderReconciliation: vi.fn(async () => ({ stop: vi.fn() })),
}));
vi.mock("../src/lib/worker-lifecycle", () => ({
  ActiveFullGenerationClaims: class {
    claim(): void {}
    release(): void {}
    snapshot(): unknown[] { return []; }
  },
  createWorkerLifecycle: vi.fn((options: { controllers: unknown[] }) => {
    mocks.lifecycleControllers = options.controllers;
    return { stop: mocks.lifecycleStop };
  }),
}));

beforeEach(() => {
  mocks.startOutboxRelay.mockResolvedValue(mocks.outboxController);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.resetModules();
  mocks.lifecycleStop.mockReset();
  mocks.startOutboxRelay.mockReset();
  mocks.outboxController.stop.mockReset();
  mocks.lifecycleControllers = [];
});

describe("T-08 fatal worker shutdown", () => {
  it("lets a fatal rejection during signal shutdown override the success exit code", async () => {
    vi.useFakeTimers();
    let resolveStop!: (result: { timedOut: boolean; interrupted: number }) => void;
    mocks.lifecycleStop.mockReturnValue(new Promise((resolve) => { resolveStop = resolve; }));
    const listeners = new Map<string, (...args: unknown[]) => void>();
    vi.spyOn(process, "on").mockImplementation(((
      event: string,
      listener: (...args: unknown[]) => void,
    ) => {
      listeners.set(event, listener);
      return process;
    }) as unknown as typeof process.on);
    const exitCodes: number[] = [];
    vi.spyOn(process, "exit").mockImplementation(((code?: number | string | null) => {
      exitCodes.push(Number(code ?? 0));
      return undefined as never;
    }) as typeof process.exit);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});

    await import("../scripts/worker");
    for (let attempt = 0; attempt < 20 && !listeners.has("unhandledRejection"); attempt += 1) {
      await Promise.resolve();
    }
    expect([...listeners.keys()]).toEqual(expect.arrayContaining([
      "SIGINT",
      "SIGTERM",
      "unhandledRejection",
      "uncaughtException",
    ]));
    expect(mocks.startOutboxRelay).toHaveBeenCalledTimes(1);
    expect(mocks.lifecycleControllers).toContain(mocks.outboxController);

    listeners.get("SIGINT")!();
    listeners.get("SIGTERM")!();
    const secret = "sk-fatal-during-shutdown";
    listeners.get("unhandledRejection")!(
      new Error(`provider fatal api_key=${secret}`),
      Promise.resolve(),
    );
    resolveStop({ timedOut: false, interrupted: 0 });
    for (let attempt = 0; attempt < 20 && exitCodes.length === 0; attempt += 1) {
      await Promise.resolve();
    }

    expect(mocks.lifecycleStop).toHaveBeenCalledTimes(1);
    expect(exitCodes).toEqual([1]);
    const fatalLog = errorLog.mock.calls
      .map(([entry]) => String(entry))
      .find((entry) => entry.includes('"event":"worker.unhandled_rejection"'));
    expect(fatalLog).toBeDefined();
    expect(fatalLog).toContain("[redacted]");
    expect(fatalLog).not.toContain(secret);
    expect(fatalLog).not.toContain("stack");
  });
});
