import { describe, expect, it, vi } from "vitest";
import { createStoryPollingController, shouldShowAttemptRecovery, type StoryStatus } from "../apps/web/app/composables/useStoryPolling";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

function scheduler() {
  const pending: Array<{ callback: () => void; delay: number }> = [];
  return {
    pending,
    setTimeout(callback: () => void, delay: number) {
      const handle = { callback, delay };
      pending.push(handle);
      return handle;
    },
    clearTimeout(handle: unknown) {
      const index = pending.indexOf(handle as { callback: () => void; delay: number });
      if (index >= 0) pending.splice(index, 1);
    },
    async runNext() {
      pending.shift()?.callback();
      await new Promise<void>((resolve) => { setImmediate(resolve); });
    },
  };
}

describe("T-11 story polling", () => {
  it("hides attempt recovery for every active generation status", () => {
    const activeStatuses: StoryStatus[] = ["queued", "checking_model", "writing_story", "building_panels", "saving"];
    for (const status of activeStatuses) {
      expect(shouldShowAttemptRecovery(status, true, true)).toBe(false);
      expect(shouldShowAttemptRecovery(status, false, true)).toBe(false);
    }
  });

  it("shows attempt recovery only for exhausted non-polling terminal errors", () => {
    expect(shouldShowAttemptRecovery("story_error", false, true)).toBe(true);
    expect(shouldShowAttemptRecovery("story_stale", false, true)).toBe(true);
    expect(shouldShowAttemptRecovery("story_error", true, true)).toBe(false);
    expect(shouldShowAttemptRecovery("story_ready", false, true)).toBe(false);
    expect(shouldShowAttemptRecovery("idle", false, true)).toBe(false);
    expect(shouldShowAttemptRecovery("story_error", false, false)).toBe(false);
  });

  it("treats queued as active and schedules a bounded poll", async () => {
    const timers = scheduler();
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({ "x-draft-token": "token" }),
      getWishes: () => "A story",
      fetchFn: vi.fn(async () => Response.json({ status: "queued", attempts: 0 })),
      storage: memoryStorage(),
      scheduler: timers,
      now: () => 1_000,
      translate: (key) => key,
    });

    await controller.restore();

    expect(controller.state.status).toBe("queued");
    expect(controller.state.polling).toBe(true);
    expect(timers.pending).toHaveLength(1);
    expect(timers.pending[0]!.delay).toBe(1_500);
    controller.stop();
  });

  it("aborts and invalidates an in-flight status response when stopped", async () => {
    const timers = scheduler();
    let resolveStatus!: (response: Response) => void;
    let statusSignal: AbortSignal | null | undefined;
    const fetchFn = vi.fn((_input, init) => {
      statusSignal = init?.signal;
      return new Promise<Response>((resolve) => { resolveStatus = resolve; });
    });
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn,
      storage: memoryStorage(),
      scheduler: timers,
      now: () => 0,
      translate: (key) => key,
    });

    const restoring = controller.restore();
    controller.stop();
    resolveStatus(Response.json({ status: "queued", attempts: 0 }));
    await restoring;

    expect(statusSignal?.aborted).toBe(true);
    expect(controller.state.polling).toBe(false);
    expect(timers.pending).toHaveLength(0);
  });

  it("stops polling and exposes the result when the story is ready", async () => {
    const timers = scheduler();
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn: vi.fn(async () => Response.json({
        status: "story_ready",
        attempts: 1,
        title: "The title",
        logline: "The logline",
      })),
      storage: memoryStorage(),
      scheduler: timers,
      now: () => 1_000,
      translate: (key) => key,
    });

    await controller.restore();

    expect(controller.state.status).toBe("story_ready");
    expect(controller.state.title).toBe("The title");
    expect(controller.state.logline).toBe("The logline");
    expect(controller.state.polling).toBe(false);
    expect(timers.pending).toHaveLength(0);
  });

  it("stops with the server error when story generation fails", async () => {
    const timers = scheduler();
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn: vi.fn(async () => Response.json({
        status: "story_error",
        attempts: 1,
        error: "Story provider failed",
      })),
      storage: memoryStorage(),
      scheduler: timers,
      now: () => 1_000,
      translate: (key) => key,
    });

    await controller.restore();

    expect(controller.state.status).toBe("story_error");
    expect(controller.state.errorText).toBe("Story provider failed");
    expect(controller.state.polling).toBe(false);
    expect(timers.pending).toHaveLength(0);
  });

  it("terminates at the polling deadline without leaving a timer", async () => {
    const timers = scheduler();
    let clock = 0;
    const fetchFn = vi.fn(async () => Response.json({ status: "queued", attempts: 0 }));
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn,
      storage: memoryStorage(),
      scheduler: timers,
      now: () => clock,
      pollTimeoutMs: 1_000,
      translate: (key) => key,
    });

    await controller.restore();
    expect(timers.pending[0]!.delay).toBe(1_000);

    clock = 1_000;
    await timers.runNext();

    expect(controller.state.status).toBe("story_error");
    expect(controller.state.errorText).toBe("timeout");
    expect(controller.state.polling).toBe(false);
    expect(timers.pending).toHaveLength(0);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("aborts a stalled status request at the deadline", async () => {
    const timers = scheduler();
    let rejectionName = "";
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn: vi.fn((_input, init) => new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        signal?.addEventListener("abort", () => {
          rejectionName = (signal.reason as DOMException).name;
          reject(signal.reason);
        }, { once: true });
      })),
      storage: memoryStorage(),
      scheduler: timers,
      pollTimeoutMs: 5,
      translate: (key) => key,
    });

    await controller.restore();

    expect(rejectionName).toBe("TimeoutError");
    expect(controller.state.status).toBe("story_error");
    expect(controller.state.errorText).toBe("timeout");
    expect(controller.state.polling).toBe(false);
    expect(timers.pending).toHaveLength(0);
  }, 200);

  it("restores persisted attempts and blocks generation at the limit", async () => {
    const storage = memoryStorage();
    storage.setItem("pt_story_attempts:draft-1", "1");
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn: vi.fn(async () => Response.json({ status: "story_error", attempts: 0, error: null })),
      storage,
      scheduler: scheduler(),
      now: () => 0,
      translate: (key) => key,
    });

    await controller.restore();

    expect(controller.state.attempts).toBe(1);
    expect(controller.attemptsExhausted.value).toBe(true);
    expect(controller.canGenerate.value).toBe(false);
    expect(controller.state.errorText).toBe("maxAttempts");
  });

  it("does not give a slow start response a fresh polling deadline", async () => {
    const timers = scheduler();
    let clock = 0;
    let resolvePost!: (response: Response) => void;
    const fetchFn = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolvePost = resolve; }))
      .mockResolvedValue(Response.json({ status: "queued", attempts: 1 }));
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn,
      storage: memoryStorage(),
      scheduler: timers,
      now: () => clock,
      pollTimeoutMs: 1_000,
      translate: (key) => key,
    });

    const starting = controller.startGeneration();
    clock = 600;
    resolvePost(Response.json({ status: "queued", attempts: 1 }, { status: 202 }));
    await starting;

    expect(timers.pending[0]?.delay).toBe(400);
    clock = 1_000;
    await timers.runNext();
    expect(controller.state.status).toBe("story_error");
    expect(controller.state.errorText).toBe("timeout");
    expect(controller.state.polling).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("times out a genuinely stalled start request without leaving polling active", async () => {
    const timers = scheduler();
    let requestSignal: AbortSignal | null | undefined;
    let rejectionName = "";
    const fetchFn = vi.fn((_input, init) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      requestSignal = signal;
      signal?.addEventListener("abort", () => {
        rejectionName = (signal.reason as DOMException).name;
        reject(signal.reason);
      }, { once: true });
    }));
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn,
      storage: memoryStorage(),
      scheduler: timers,
      pollTimeoutMs: 5,
      translate: (key) => key,
    });

    const starting = controller.startGeneration();
    const outcome = await Promise.race([
      starting.then(() => "settled"),
      new Promise<"stalled">((resolve) => { setTimeout(() => resolve("stalled"), 50); }),
    ]);

    expect(outcome).toBe("settled");
    expect(requestSignal?.aborted).toBe(true);
    expect(rejectionName).toBe("TimeoutError");
    expect(controller.state.status).toBe("story_error");
    expect(controller.state.errorText).toBe("timeout");
    expect(controller.state.polling).toBe(false);
    expect(timers.pending).toHaveLength(0);
  }, 200);

  it("does not restore or restart polling when a pending start response arrives after stop", async () => {
    const timers = scheduler();
    let resolvePost!: (response: Response) => void;
    const fetchFn = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolvePost = resolve; }))
      .mockResolvedValue(Response.json({ status: "queued", attempts: 1 }));
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn,
      storage: memoryStorage(),
      scheduler: timers,
      now: () => 0,
      translate: (key) => key,
    });

    const starting = controller.startGeneration();
    controller.stop();
    resolvePost(Response.json({ status: "queued", attempts: 1 }, { status: 202 }));
    await starting;

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(controller.state.polling).toBe(false);
    expect(timers.pending).toHaveLength(0);
  });

  it("persists a started attempt and begins polling the queued story", async () => {
    const storage = memoryStorage();
    const timers = scheduler();
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(Response.json({ status: "queued", attempts: 0 }, { status: 202 }))
      .mockResolvedValueOnce(Response.json({ status: "queued", attempts: 0 }));
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({ "x-draft-token": "token" }),
      getWishes: () => "A story",
      fetchFn,
      storage,
      scheduler: timers,
      now: () => 0,
      translate: (key) => key,
    });

    await controller.startGeneration();

    expect(fetchFn).toHaveBeenNthCalledWith(1, "/api/drafts/draft-1/story/generate", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ wishes: "A story" }),
    }));
    expect(controller.state.attempts).toBe(1);
    expect(storage.getItem("pt_story_attempts:draft-1")).toBe("1");
    expect(controller.state.status).toBe("queued");
    expect(controller.state.polling).toBe(true);
    expect(timers.pending).toHaveLength(1);
    controller.stop();
  });

  it("keeps every active progress status polling", async () => {
    for (const activeStatus of ["checking_model", "writing_story", "building_panels", "saving"] as const) {
      const timers = scheduler();
      const controller = createStoryPollingController({
        draftId: "draft-1",
        apiBase: "",
        getHeaders: () => ({}),
        getWishes: () => "A story",
        fetchFn: vi.fn(async () => Response.json({ status: activeStatus, attempts: 0 })),
        storage: memoryStorage(),
        scheduler: timers,
        now: () => 0,
        translate: (key) => key,
      });

      await controller.restore();

      expect(controller.state.status).toBe(activeStatus);
      expect(controller.state.polling).toBe(true);
      expect(timers.pending).toHaveLength(1);
      controller.stop();
    }
  });

  it("preserves story_stale as a terminal server state", async () => {
    const timers = scheduler();
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn: vi.fn(async () => Response.json({ status: "story_stale", attempts: 0 })),
      storage: memoryStorage(),
      scheduler: timers,
      now: () => 0,
      translate: (key) => key,
    });

    await controller.restore();

    expect(controller.state.status).toBe("story_stale");
    expect(controller.state.errorText).toBe("stale");
    expect(controller.state.polling).toBe(false);
    expect(timers.pending).toHaveLength(0);
  });

  it("fails closed on an unknown status instead of polling forever", async () => {
    const timers = scheduler();
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn: vi.fn(async () => Response.json({ status: "future_state", attempts: 0 })),
      storage: memoryStorage(),
      scheduler: timers,
      now: () => 0,
      translate: (key, params) => key === "generateFailed" ? `generateFailed:${params?.status}` : key,
    });

    await controller.restore();

    expect(controller.state.status).toBe("story_error");
    expect(controller.state.errorText).toBe("generateFailed:future_state");
    expect(controller.state.polling).toBe(false);
    expect(timers.pending).toHaveLength(0);
  });

  it("leaves an idle draft ready for a first generation attempt", async () => {
    const timers = scheduler();
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn: vi.fn(async () => Response.json({ status: "idle", attempts: 0 })),
      storage: memoryStorage(),
      scheduler: timers,
      now: () => 0,
      translate: (key) => key,
    });

    await controller.restore();

    expect(controller.state.status).toBe("idle");
    expect(controller.state.polling).toBe(false);
    expect(controller.canGenerate.value).toBe(true);
    expect(timers.pending).toHaveLength(0);
  });

  it("shows max-attempts guidance when the server rejects another attempt", async () => {
    const fetchFn = vi.fn(async () => Response.json({ error: "Too many story generation attempts" }, { status: 429 }));
    const controller = createStoryPollingController({
      draftId: "draft-1",
      apiBase: "",
      getHeaders: () => ({}),
      getWishes: () => "A story",
      fetchFn,
      storage: memoryStorage(),
      scheduler: scheduler(),
      now: () => 0,
      translate: (key) => key,
    });

    await controller.startGeneration();

    expect(controller.state.status).toBe("story_error");
    expect(controller.state.errorText).toBe("maxAttempts");
    expect(controller.state.polling).toBe(false);
    expect(controller.canGenerate.value).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
