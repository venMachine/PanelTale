import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Тесты flow2 story backend.
 * Все генерации — через FakeFlow2StoryProvider (детерминированные заглушки, без сети).
 * Реальных запросов к AITunnel здесь нет.
 */

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-flow2-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-flow2";

const BASE = "http://test.local";
let db: typeof import("../src/lib/db").db;
let runFlow2StoryJob: typeof import("../src/lib/flow2").runFlow2StoryJob;
let readFlow2StoryState: typeof import("../src/lib/flow2").readFlow2StoryState;
let readFlow2StoryScript: typeof import("../src/lib/flow2").readFlow2StoryScript;
let FakeFlow2StoryProvider: typeof import("../src/lib/flow2").FakeFlow2StoryProvider;
let buildFlow2StoryPrompt: typeof import("../src/lib/flow2").buildFlow2StoryPrompt;
let assertPromptIsTextOnly: typeof import("../src/lib/flow2").assertPromptIsTextOnly;
let POST_GENERATE: typeof import("../src/app/api/drafts/[id]/story/generate/route").POST;
let GET_STORY: typeof import("../src/app/api/drafts/[id]/story/route").GET;
let FLOW2_STORY_MODELS: typeof import("../src/lib/flow2").FLOW2_STORY_MODELS;
let FLOW2_MAX_ATTEMPTS: typeof import("../src/lib/flow2").FLOW2_MAX_ATTEMPTS;

const createdOrders: string[] = [];

function req(url: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${BASE}${url}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function makeOrder(overrides: Record<string, unknown> = {}) {
  const order = await db.order.create({
    data: {
      guestToken: `test-flow2-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 4,
      storyAnswers: { meeting: "В кофейне", likes: "Горы" },
      characters: { create: [{ position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
      ...overrides,
    },
    include: { characters: true, consents: true },
  });
  createdOrders.push(order.id);
  return order;
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ runFlow2StoryJob, readFlow2StoryState, readFlow2StoryScript, FakeFlow2StoryProvider, buildFlow2StoryPrompt, assertPromptIsTextOnly, FLOW2_STORY_MODELS, FLOW2_MAX_ATTEMPTS } = await import("../src/lib/flow2"));
  ({ POST: POST_GENERATE } = await import("../src/app/api/drafts/[id]/story/generate/route"));
  ({ GET: GET_STORY } = await import("../src/app/api/drafts/[id]/story/route"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.$executeRaw`DELETE FROM pgboss.job WHERE data->>${"orderId"} = ${id}`.catch(() => {});
    await db.jobOutbox.deleteMany({ where: { payload: { path: ["orderId"], equals: id } } });
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("flow2 story: лимит пользовательских запусков", () => {
  it("allows one user attempt", () => {
    expect(FLOW2_MAX_ATTEMPTS).toBe(1);
  });
});

describe("flow2 story: fallback по моделям", () => {
  it("использует 3 модели последовательно: gemini-helium → qwen4-max → deepseek-v4.1-flash-1214", async () => {
    expect(FLOW2_STORY_MODELS).toEqual(["gemini-helium", "qwen4-max", "deepseek-v4.1-flash-1214"]);
  });

  it("при успехе первой модели не вызывает остальные", async () => {
    const order = await makeOrder();
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium"),
      new FakeFlow2StoryProvider("qwen4-max"),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214"),
    ];
    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    const result = await runFlow2StoryJob(order.id, 1, input, { providers });

    expect(result.status).toBe("story_ready");
    expect(result.modelId).toBe("gemini-helium");
    expect(providers[0]!.calls).toBe(1);
    expect(providers[1]!.calls).toBe(0);
    expect(providers[2]!.calls).toBe(0);
  });

  it("при unavailable первой модели переходит ко второй", async () => {
    const order = await makeOrder();
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium", { failMode: "unavailable" }),
      new FakeFlow2StoryProvider("qwen4-max"),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214"),
    ];

    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    const result = await runFlow2StoryJob(order.id, 1, input, { providers });

    expect(result.status).toBe("story_ready");
    expect(result.modelId).toBe("qwen4-max");
    expect(result.attempts).toBe(1);
    expect(providers[0]!.calls).toBe(1);
    expect(providers[1]!.calls).toBe(1);
    expect(providers[2]!.calls).toBe(0);
  });

  it("при ошибке первой модели переходит ко второй", async () => {
    const order = await makeOrder();
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium", { failMode: "error" }),
      new FakeFlow2StoryProvider("qwen4-max"),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214"),
    ];

    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    const result = await runFlow2StoryJob(order.id, 1, input, { providers });

    expect(result.status).toBe("story_ready");
    expect(result.modelId).toBe("qwen4-max");
    expect(result.attempts).toBe(1);
  });

  it("при ошибках первых двух моделей создаёт весь сюжет третьей", async () => {
    const order = await makeOrder();
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium", { failMode: "error" }),
      new FakeFlow2StoryProvider("qwen4-max", { failMode: "unavailable" }),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214"),
    ];
    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    const result = await runFlow2StoryJob(order.id, 1, input, { providers });

    expect(result.status).toBe("story_ready");
    expect(result.modelId).toBe("deepseek-v4.1-flash-1214");
    expect(providers.map((provider) => provider.calls)).toEqual([1, 1, 1]);
  });
});

describe("flow2 story: все ошибки", () => {
  it("при всех ошибках моделей — статус story_error, wishes сохранены", async () => {
    const order = await makeOrder({
      storyAnswers: { meeting: "В кофейне", likes: "Горы", wishes: "История о любви" },
    });
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium", { failMode: "error" }),
      new FakeFlow2StoryProvider("qwen4-max", { failMode: "error" }),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214", { failMode: "error" }),
    ];

    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    const result = await runFlow2StoryJob(order.id, 1, input, { providers });

    expect(result.status).toBe("story_error");
    expect(result.attempts).toBe(1);
    expect(result.error).toBeTruthy();

    // Проверяем что wishes сохранены в storyAnswers (они сохраняются API endpoint'ом)
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    const storyAnswers = (fresh.storyAnswers ?? {}) as Record<string, string>;
    expect(storyAnswers.wishes).toBe("История о любви");
  });
});

describe("flow2 story: один запрос к каждой модели", () => {
  it("при ошибках вызывает три модели по одному разу и останавливается", async () => {
    const order = await makeOrder();
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium", { failMode: "error" }),
      new FakeFlow2StoryProvider("qwen4-max", { failMode: "error" }),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214", { failMode: "error" }),
      new FakeFlow2StoryProvider("gemini-helium", { failMode: "error" }), // 4-й провайдер не должен вызываться
    ];

    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    const result = await runFlow2StoryJob(order.id, 1, input, { providers });

    expect(result.status).toBe("story_error");
    expect(result.attempts).toBe(1);
    expect(providers[0]!.calls).toBe(1);
    expect(providers[1]!.calls).toBe(1);
    expect(providers[2]!.calls).toBe(1);
    expect(providers[3]!.calls).toBe(0);
  });
});

describe("flow2 story: идемпотентность API", () => {
  it("повторный POST при активном job возвращает 200, не создаёт новый", async () => {
    const order = await makeOrder({
      storyJson: {
        flowVersion: 2,
        status: "queued",
        attempts: 0,
        revision: 1,
        title: null,
        logline: null,
        script: null,
        scriptHash: null,
        modelId: null,
        requestId: null,
        costRub: null,
        error: null,
      },
    });

    const res1 = await POST_GENERATE(
      req(`/api/drafts/${order.id}/story/generate`, "POST", { wishes: "Новая история" }, { "x-draft-token": order.guestToken }),
      { params: Promise.resolve({ id: order.id }) },
    );

    expect(res1.status).toBe(200);
    const body1 = await res1.json();
    expect(body1.status).toBe("queued");

    // Второй запрос — идемпотентный
    const res2 = await POST_GENERATE(
      req(`/api/drafts/${order.id}/story/generate`, "POST", { wishes: "Новая история" }, { "x-draft-token": order.guestToken }),
      { params: Promise.resolve({ id: order.id }) },
    );

    expect(res2.status).toBe(200);
    const body2 = await res2.json();
    expect(body2.revision).toBe(body1.revision);
  });
});

describe("flow2 story: платные предусловия", () => {
  it("direct API without photo_processing consent returns 400 and does not enqueue", async () => {
    const order = await makeOrder({ pageCount: 50, consents: { create: [] } });

    const res = await POST_GENERATE(
      req(`/api/drafts/${order.id}/story/generate`, "POST", { wishes: "История" }, { "x-draft-token": order.guestToken }),
      { params: Promise.resolve({ id: order.id }) },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "photo_processing consent required" });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyAnswers).toEqual(order.storyAnswers);
    const jobs = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = ${"book.story"} AND data->>${"orderId"} = ${order.id}`;
    expect(Number(jobs[0]?.count)).toBe(0);
  });

  it("rejects a hero without a nonblank name before enqueueing", async () => {
    const order = await makeOrder({
      pageCount: 50,
      characters: { create: [{ position: 0, name: "  ", role: "", description: "Рыжая", photoKeys: [] }] },
    });

    const res = await POST_GENERATE(
      req(`/api/drafts/${order.id}/story/generate`, "POST", { wishes: "История" }, { "x-draft-token": order.guestToken }),
      { params: Promise.resolve({ id: order.id }) },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "valid hero with name and photo or description required" });
    const jobs = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = ${"book.story"} AND data->>${"orderId"} = ${order.id}`;
    expect(Number(jobs[0]?.count)).toBe(0);
  });

  it("accepts a draft with at least one valid hero", async () => {
    const originalHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
    const ip = "198.51.100.123";
    process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
    const order = await makeOrder({
      pageCount: 50,
      characters: { create: [
        { position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] },
        { position: 1, name: " ", role: "", description: "", photoKeys: [] },
      ] },
    });

    try {
      const res = await POST_GENERATE(
        req(`/api/drafts/${order.id}/story/generate`, "POST", { wishes: "История" }, {
          "x-draft-token": order.guestToken,
          "x-nginx-client-ip": ip,
        }),
        { params: Promise.resolve({ id: order.id }) },
      );
      expect(res.status).toBe(202);
    } finally {
      if (originalHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
      else process.env.TRUSTED_CLIENT_IP_HEADER = originalHeader;
      await db.storyQuota.deleteMany({ where: { subject: `ip:${ip}` } });
    }
  });

  it("rejects an invalid order configuration before enqueueing", async () => {
    const order = await makeOrder({ pageCount: null });

    const res = await POST_GENERATE(
      req(`/api/drafts/${order.id}/story/generate`, "POST", { wishes: "История" }, { "x-draft-token": order.guestToken }),
      { params: Promise.resolve({ id: order.id }) },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid order configuration: MISSING_REQUIRED" });
    const jobs = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = ${"book.story"} AND data->>${"orderId"} = ${order.id}`;
    expect(Number(jobs[0]?.count)).toBe(0);
  });
});

describe("flow2 story: DB quota", () => {
  it("parallel requests cannot exceed the IP quota", async () => {
    const originalHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
    const originalLimit = process.env.STORY_QUOTA_IP_PER_MONTH;
    const ip = "198.51.100.120";
    process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
    process.env.STORY_QUOTA_IP_PER_MONTH = "1";
    const [firstOrder, secondOrder] = await Promise.all([makeOrder({ pageCount: 50 }), makeOrder({ pageCount: 50 })]);
    const requestFor = (order: Awaited<ReturnType<typeof makeOrder>>) => req(
      `/api/drafts/${order.id}/story/generate`,
      "POST",
      { wishes: "История" },
      { "x-draft-token": order.guestToken, "x-nginx-client-ip": ip },
    );

    try {
      const responses = await Promise.all([
        POST_GENERATE(requestFor(firstOrder), { params: Promise.resolve({ id: firstOrder.id }) }),
        POST_GENERATE(requestFor(secondOrder), { params: Promise.resolve({ id: secondOrder.id }) }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([202, 429]);
      expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
    } finally {
      if (originalHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
      else process.env.TRUSTED_CLIENT_IP_HEADER = originalHeader;
      if (originalLimit === undefined) delete process.env.STORY_QUOTA_IP_PER_MONTH;
      else process.env.STORY_QUOTA_IP_PER_MONTH = originalLimit;
      await db.$executeRaw`DELETE FROM "StoryQuota" WHERE subject = ${`ip:${ip}`}`.catch(() => {});
    }
  });
});

describe("flow2 story: idempotent quota", () => {
  it("parallel first requests for one draft consume quota only once", async () => {
    const originalHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
    const originalLimit = process.env.STORY_QUOTA_IP_PER_MONTH;
    const ip = "198.51.100.122";
    process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
    process.env.STORY_QUOTA_IP_PER_MONTH = "2";
    const order = await makeOrder({ pageCount: 50 });
    const requestFor = () => req(`/api/drafts/${order.id}/story/generate`, "POST", { wishes: "История" }, {
      "x-draft-token": order.guestToken,
      "x-nginx-client-ip": ip,
    });

    try {
      const responses = await Promise.all([
        POST_GENERATE(requestFor(), { params: Promise.resolve({ id: order.id }) }),
        POST_GENERATE(requestFor(), { params: Promise.resolve({ id: order.id }) }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([200, 202]);
      expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
      const jobs = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = ${"book.story"} AND data->>${"orderId"} = ${order.id}`;
      expect(Number(jobs[0]?.count)).toBe(1);
    } finally {
      if (originalHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
      else process.env.TRUSTED_CLIENT_IP_HEADER = originalHeader;
      if (originalLimit === undefined) delete process.env.STORY_QUOTA_IP_PER_MONTH;
      else process.env.STORY_QUOTA_IP_PER_MONTH = originalLimit;
      await db.storyQuota.deleteMany({ where: { subject: `ip:${ip}` } });
    }
  });

  it("an active story job does not consume another quota reservation", async () => {
    const originalHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
    const ip = "198.51.100.121";
    process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
    const order = await makeOrder({
      pageCount: 50,
      storyJson: { flowVersion: 2, status: "queued", attempts: 0, revision: 3 },
    });
    await db.storyQuota.create({ data: { subject: `ip:${ip}` } });

    try {
      const response = await POST_GENERATE(
        req(`/api/drafts/${order.id}/story/generate`, "POST", { wishes: "История" }, {
          "x-draft-token": order.guestToken,
          "x-nginx-client-ip": ip,
        }),
        { params: Promise.resolve({ id: order.id }) },
      );
      expect(response.status).toBe(200);
      expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
    } finally {
      if (originalHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
      else process.env.TRUSTED_CLIENT_IP_HEADER = originalHeader;
      await db.storyQuota.deleteMany({ where: { subject: `ip:${ip}` } });
    }
  });
});

describe("flow2 story: ownership и CSRF", () => {
  it("чужой токен — 404", async () => {
    const order = await makeOrder();

    const res = await POST_GENERATE(
      req(`/api/drafts/${order.id}/story/generate`, "POST", { wishes: "История" }, { "x-draft-token": "deadbeef" }),
      { params: Promise.resolve({ id: order.id }) },
    );

    expect(res.status).toBe(404);
  });

  it("GET story — владельцу 200, чужому 404", async () => {
    const order = await makeOrder();

    const own = await GET_STORY(
      req(`/api/drafts/${order.id}/story`, "GET", undefined, { "x-draft-token": order.guestToken }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(own.status).toBe(200);

    const foreign = await GET_STORY(
      req(`/api/drafts/${order.id}/story`, "GET", undefined, { "x-draft-token": "deadbeef" }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(foreign.status).toBe(404);
  });
});

describe("flow2 story: Zod валидация", () => {
  it("без wishes — 400", async () => {
    const order = await makeOrder();

    const res = await POST_GENERATE(
      req(`/api/drafts/${order.id}/story/generate`, "POST", {}, { "x-draft-token": order.guestToken }),
      { params: Promise.resolve({ id: order.id }) },
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("wishes is required");
  });

  it("пустой wishes — 400", async () => {
    const order = await makeOrder();

    const res = await POST_GENERATE(
      req(`/api/drafts/${order.id}/story/generate`, "POST", { wishes: "" }, { "x-draft-token": order.guestToken }),
      { params: Promise.resolve({ id: order.id }) },
    );

    expect(res.status).toBe(400);
  });
});

describe("flow2 story: prompt без фото и секретов", () => {
  it("промпт не содержит photoKeys, signed URL, токенов", () => {
    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    const prompt = buildFlow2StoryPrompt(input);

    // Не должно быть приватных данных
    expect(prompt).not.toContain("photoKeys");
    expect(prompt).not.toContain("http://");
    expect(prompt).not.toContain("https://");
    expect(prompt).not.toContain("guestToken");
    expect(prompt).not.toContain("x-draft-token");
    expect(prompt).not.toContain("api_key");

    // Проверка через assertPromptIsTextOnly
    expect(() => assertPromptIsTextOnly(prompt)).not.toThrow();
  });

  it("assertPromptIsTextOnly ловит forbidden данные", () => {
    expect(() => assertPromptIsTextOnly("https://example.com")).toThrow();
    expect(() => assertPromptIsTextOnly("photoKeys: []")).toThrow();
    expect(() => assertPromptIsTextOnly("guestToken: abc")).toThrow();
  });
});

describe("flow2 story: без typesetting", () => {
  it("runFlow2StoryJob не вызывает typesetting", async () => {
    const order = await makeOrder();
    const providers = [new FakeFlow2StoryProvider("gemini-helium")];

    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    // runFlow2StoryJob не импортирует и не вызывает typesetting
    // Это проверяется тем, что runner.ts не содержит импорта typesetting
    const runnerSource = await import("node:fs/promises").then((fs) =>
      fs.readFile("c:/work/proekt4/comicforge/src/lib/flow2/runner.ts", "utf-8"),
    );
    expect(runnerSource).not.toContain("typesetComicRevision");
    expect(runnerSource).not.toContain("typesetting");

    // Запускаем job и проверяем что всё работает без typesetting
    const result = await runFlow2StoryJob(order.id, 1, input, { providers });
    expect(result.status).toBe("story_ready");
  });
});

describe("flow2 story: чтение состояния и скрипта", () => {
  it("readFlow2StoryState возвращает статус без приватных данных", async () => {
    const order = await makeOrder();
    const providers = [new FakeFlow2StoryProvider("gemini-helium")];

    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    await runFlow2StoryJob(order.id, 1, input, { providers });

    const state = await readFlow2StoryState(order.id);
    expect(state).not.toBeNull();
    expect(state!.status).toBe("story_ready");
    expect(state!.title).toBeTruthy();
    expect(state!.modelId).toBe("gemini-helium");

    // Не должно быть script, scriptHash в API ответе
    expect((state as Record<string, unknown>).script).toBeUndefined();
    expect((state as Record<string, unknown>).scriptHash).toBeUndefined();
  });

  it("readFlow2StoryScript возвращает ComicScript для full-comic", async () => {
    const order = await makeOrder();
    const providers = [new FakeFlow2StoryProvider("gemini-helium")];

    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    await runFlow2StoryJob(order.id, 1, input, { providers });

    const script = await readFlow2StoryScript(order.id);
    expect(script).not.toBeNull();
    expect(script!.title).toBeTruthy();
    expect(script!.locale).toBe("ru");
    expect(script!.pages.length).toBe(4);
  });
});

describe("flow2 story: прогресс по факту", () => {
  it("вызывает onProgress с правильными этапами", async () => {
    const order = await makeOrder();
    const providers = [new FakeFlow2StoryProvider("gemini-helium")];
    const progressCalls: string[] = [];

    const input = {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 4,
      locale: "ru" as const,
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    };

    await runFlow2StoryJob(order.id, 1, input, {
      providers,
      onProgress: async (progress) => {
        progressCalls.push(progress);
      },
    });

    expect(progressCalls).toContain("checking_model");
    expect(progressCalls).toContain("writing_story");
    expect(progressCalls).toContain("building_panels");
    expect(progressCalls).toContain("saving");
    expect(progressCalls).toContain("story_ready");
  });
});

describe("flow2 story: строгий JSON-контракт в prompt", () => {
  it("фиксирует arc, строковый costumeColors, абсолютные координаты и типы панелей", () => {
    const prompt = buildFlow2StoryPrompt({
      occasion: "Новый год",
      styleId: "superheroes",
      pageCount: 5,
      locale: "ru",
      heroes: [{ name: "Джесика", role: "Героиня", description: "девочка" }],
      wishes: "Про метель и звезду",
    });
    expect(prompt).toContain('"arc": {');
    expect(prompt).toContain('"costumeColors": string | null');
    expect(prompt).toContain("NEVER an array");
    expect(prompt).toContain("normalized to the FULL PAGE size");
    expect(prompt).toContain("NEVER relative to the panel");
    expect(prompt).toContain('"silent": speaker=null, text=null, safeZone=null, tailTarget=null');
    expect(prompt).toContain('type="cover-title"');
    expect(prompt).toContain('Cover panels: only "cover-title" or "caption" allowed (NO dedication, NO dialogue, NO silent)');
    expect(prompt).toContain("continuity.previousPanelId");
  });
});
