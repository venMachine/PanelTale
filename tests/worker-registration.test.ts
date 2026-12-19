import { describe, expect, it, vi } from "vitest";
import { registerFlow2Handlers, handleFull, type Flow2WorkerDeps } from "../src/lib/flow2/worker-handlers";
import { QUEUES } from "../src/lib/queue";

type WorkHandler = (jobs: Array<{ data: unknown }>) => Promise<void>;

function fakeBoss() {
  const handlers = new Map<string, WorkHandler>();
  return {
    handlers,
    work: async (queue: string, handler: WorkHandler) => {
      handlers.set(queue, handler);
    },
  };
}

function fakeDeps(): Flow2WorkerDeps & { calls: { story: unknown[]; cover: unknown[]; full: unknown[] } } {
  const calls = { story: [] as unknown[], cover: [] as unknown[], full: [] as unknown[] };
  return {
    calls,
    db: {} as Flow2WorkerDeps["db"],
    runStory: vi.fn(async (...args: unknown[]) => { calls.story.push(args); }) as unknown as Flow2WorkerDeps["runStory"],
    runCover: vi.fn(async (...args: unknown[]) => { calls.cover.push(args); }) as unknown as Flow2WorkerDeps["runCover"],
    runFull: vi.fn(async (...args: unknown[]) => { calls.full.push(args); }) as unknown as Flow2WorkerDeps["runFull"],
    createProviders: vi.fn(() => []),
  };
}

describe("registerFlow2Handlers", () => {
  it("регистрирует ровно book.story, book.cover, book.full — без book.preview", async () => {
    const boss = fakeBoss();
    const deps = fakeDeps();
    await registerFlow2Handlers(boss as never, deps);

    const registered = [...boss.handlers.keys()].sort();
    expect(registered).toEqual([QUEUES.cover, QUEUES.fullBook, QUEUES.story].sort());
    expect(registered).not.toContain("book.preview");
    expect(registered).not.toContain("book.panel");
    expect(registered).not.toContain("book.pdf");
  });

  it("legacy full payload (без flowVersion) не вызывает runFlow2FullJob", async () => {
    const deps = fakeDeps();
    const boss = fakeBoss();
    await registerFlow2Handlers(boss as never, deps);

    const fullHandler = boss.handlers.get(QUEUES.fullBook)!;
    await fullHandler([{ data: { orderId: "order-1", mode: "start" } }]);

    expect(deps.runFull).not.toHaveBeenCalled();
  });

  it("корректный flow2 payload вызывает runFlow2FullJob с orderId и revision", async () => {
    const deps = fakeDeps();
    const boss = fakeBoss();
    await registerFlow2Handlers(boss as never, deps);

    const fullHandler = boss.handlers.get(QUEUES.fullBook)!;
    await fullHandler([{ data: { orderId: "order-2", revision: 3, mode: "start", flowVersion: 2 } }]);

    expect(deps.runFull).toHaveBeenCalledWith("order-2", 3);
  });

  it("flow2 payload с revision < 1 игнорируется", async () => {
    const deps = fakeDeps();
    const boss = fakeBoss();
    await registerFlow2Handlers(boss as never, deps);

    const fullHandler = boss.handlers.get(QUEUES.fullBook)!;
    await fullHandler([{ data: { orderId: "order-3", revision: 0, mode: "start", flowVersion: 2 } }]);

    expect(deps.runFull).not.toHaveBeenCalled();
  });
});

describe("handleFull (unit)", () => {
  it("не вызывает runFull для legacy payload", async () => {
    const deps = fakeDeps();
    await handleFull({ orderId: "x" }, deps);
    expect(deps.runFull).not.toHaveBeenCalled();
  });

  it("вызывает runFull для flowVersion=2 и revision>=1", async () => {
    const deps = fakeDeps();
    await handleFull({ orderId: "x", revision: 1, mode: "start", flowVersion: 2 }, deps);
    expect(deps.runFull).toHaveBeenCalledWith("x", 1);
  });
});
