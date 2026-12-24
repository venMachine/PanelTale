import { computed, reactive } from "vue";

export type StoryStatus =
  | "idle"
  | "queued"
  | "checking_model"
  | "writing_story"
  | "building_panels"
  | "saving"
  | "story_ready"
  | "story_error"
  | "story_stale";

export function shouldShowAttemptRecovery(status: StoryStatus, polling: boolean, attemptsExhausted: boolean) {
  return attemptsExhausted && !polling && (status === "story_error" || status === "story_stale");
}

export type StoryResponse = {
  status: StoryStatus;
  attempts?: number;
  title?: string | null;
  logline?: string | null;
  error?: string | null;
};

export type StoryScheduler = {
  setTimeout: (callback: () => void, delay: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

export type StoryPollingOptions = {
  draftId: string;
  getDraftId?: () => string;
  apiBase: string;
  getHeaders: () => Record<string, string>;
  getWishes: () => string;
  fetchFn?: typeof fetch;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  scheduler?: StoryScheduler;
  now?: () => number;
  translate?: (key: string, params?: Record<string, string | number>) => string;
  maxAttempts?: number;
  pollTimeoutMs?: number;
};

const defaultScheduler: StoryScheduler = {
  setTimeout: (callback, delay) => setTimeout(callback, delay),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createStoryPollingController(options: StoryPollingOptions) {
  const state = reactive({
    status: "idle" as StoryStatus,
    attempts: 0,
    title: "",
    logline: "",
    errorText: "",
    polling: false,
  });
  const fetchFn = options.fetchFn ?? fetch;
  const scheduler = options.scheduler ?? defaultScheduler;
  const now = options.now ?? Date.now;
  const pollTimeoutMs = options.pollTimeoutMs ?? 15 * 60_000;
  const maxAttempts = options.maxAttempts ?? 1;
  const attemptsExhausted = computed(() => state.attempts >= maxAttempts);
  const canGenerate = computed(() => options.getWishes().trim().length > 0 && !state.polling && !attemptsExhausted.value);
  let timer: unknown = null;
  let deadline = 0;
  let runId = 0;
  let activeRequest: AbortController | null = null;

  function scheduleTick(tick: () => Promise<void>, delay: number) {
    const boundedDelay = Math.min(delay, Math.max(0, deadline - now()));
    timer = scheduler.setTimeout(() => {
      timer = null;
      void tick();
    }, boundedDelay);
  }

  async function restore() {
    await poll(++runId, now() + pollTimeoutMs);
  }

  async function poll(run: number, flowDeadline: number) {
    const draftId = options.getDraftId?.() ?? options.draftId;
    const storage = options.storage ?? localStorage;
    const savedAttempts = Number(storage.getItem(`pt_story_attempts:${draftId}`));
    if (Number.isFinite(savedAttempts) && savedAttempts >= 0) state.attempts = savedAttempts;
    state.polling = true;
    state.errorText = "";
    deadline = flowDeadline;

    async function tick(): Promise<void> {
      if (run !== runId) return;
      if (now() >= deadline) {
        state.status = "story_error";
        state.errorText = options.translate?.("timeout") ?? "timeout";
        state.polling = false;
        return;
      }
      const requestController = new AbortController();
      activeRequest = requestController;
      try {
        const response = await fetchFn(`${options.apiBase}/api/drafts/${draftId}/story`, {
          credentials: "include",
          headers: options.getHeaders(),
          signal: AbortSignal.any([
            requestController.signal,
            AbortSignal.timeout(Math.max(1, deadline - now())),
          ]),
        });
        if (run !== runId) return;
        if (!response.ok) {
          if (response.status === 404) {
            scheduleTick(tick, 2_000);
            return;
          }
          state.status = "story_error";
          state.errorText = options.translate?.("pollFailed") ?? "pollFailed";
          state.polling = false;
          return;
        }
        const data = await response.json() as StoryResponse;
        if (run !== runId) return;
        state.attempts = Math.max(state.attempts, data.attempts ?? 0);
        if (data.status === "story_ready") {
          state.status = "story_ready";
          state.title = data.title ?? "";
          state.logline = data.logline ?? "";
          state.polling = false;
          return;
        }
        if (data.status === "story_error") {
          state.status = "story_error";
          state.errorText = attemptsExhausted.value && !data.error
            ? options.translate?.("maxAttempts") ?? "maxAttempts"
            : data.error || options.translate?.("generateFailed", { status: "error" }) || "generateFailed";
          state.polling = false;
          return;
        }
        if (data.status === "story_stale") {
          state.status = "story_stale";
          state.errorText = options.translate?.("stale") ?? "stale";
          state.polling = false;
          return;
        }
        if (["queued", "checking_model", "writing_story", "building_panels", "saving"].includes(data.status)) {
          state.status = data.status;
          state.polling = true;
          scheduleTick(tick, 1_500);
          return;
        }
        if (data.status === "idle") {
          state.status = "idle";
          state.polling = false;
          return;
        }
        state.status = "story_error";
        state.errorText = options.translate?.("generateFailed", { status: data.status }) ?? "generateFailed";
        state.polling = false;
      } catch (error) {
        if (run !== runId) return;
        state.status = "story_error";
        state.errorText = error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)
          ? options.translate?.("timeout") ?? "timeout"
          : options.translate?.("network") ?? "network";
        state.polling = false;
      } finally {
        if (activeRequest === requestController) activeRequest = null;
      }
    }

    await tick();
  }

  function stop() {
    runId += 1;
    activeRequest?.abort();
    activeRequest = null;
    if (timer !== null) scheduler.clearTimeout(timer);
    timer = null;
    state.polling = false;
  }

  async function startGeneration() {
    if (!canGenerate.value) return;
    const run = ++runId;
    deadline = now() + pollTimeoutMs;
    const draftId = options.getDraftId?.() ?? options.draftId;
    const wishes = options.getWishes();
    const storage = options.storage ?? localStorage;
    state.status = "checking_model";
    state.polling = true;
    state.errorText = "";
    state.attempts += 1;
    storage.setItem(`pt_story_attempts:${draftId}`, String(state.attempts));

    const requestController = new AbortController();
    activeRequest = requestController;
    try {
      const response = await fetchFn(`${options.apiBase}/api/drafts/${draftId}/story/generate`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", ...options.getHeaders() },
        body: JSON.stringify({ wishes }),
        signal: AbortSignal.any([
          requestController.signal,
          AbortSignal.timeout(Math.max(1, deadline - now())),
        ]),
      });
      if (run !== runId) return;
      if (!response.ok) {
        state.status = "story_error";
        state.errorText = response.status === 429
          ? options.translate?.("maxAttempts") ?? "maxAttempts"
          : options.translate?.("generateFailed", { status: response.status }) ?? "generateFailed";
        state.polling = false;
        return;
      }
      await poll(run, deadline);
    } catch (error) {
      if (run !== runId) return;
      state.status = "story_error";
      state.errorText = error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)
        ? options.translate?.("timeout") ?? "timeout"
        : options.translate?.("network") ?? "network";
      state.polling = false;
    } finally {
      if (activeRequest === requestController) activeRequest = null;
    }
  }

  return { state, canGenerate, attemptsExhausted, startGeneration, restore, stop };
}
