import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Phase 1 integration tests.
 * Tests VLM retry logic, quota, captcha via runFlow2FullJob and preview route.
 */

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-phase1-integration-"));
const originalTrustedHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-phase1-int";

let db: typeof import("../src/lib/db").db;
let storage: typeof import("../src/lib/storage").storage;
let runFlow2StoryJob: typeof import("../src/lib/flow2").runFlow2StoryJob;
let FakeFlow2StoryProvider: typeof import("../src/lib/flow2").FakeFlow2StoryProvider;
let runFlow2CoverJob: typeof import("../src/lib/flow2").runFlow2CoverJob;
let runFlow2FullJob: typeof import("../src/lib/flow2").runFlow2FullJob;
let FakeFlow2ImageProvider: typeof import("../src/lib/flow2").FakeFlow2ImageProvider;
let previewPost: typeof import("../src/app/api/drafts/[id]/preview/route").POST;

const createdOrders: string[] = [];

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

async function makeOrderWithStory(overrides: Record<string, unknown> = {}) {
  const order = await db.order.create({
    data: {
      guestToken: `test-int-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 2,
      storyAnswers: { meeting: "В кофейне", likes: "Горы" },
      characters: {
        create: [{
          position: 0,
          name: "Маша",
          role: "Жена",
          description: "Рыжая",
          photoKeys: [],
          sheetKey: null,
        }],
      },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
      ...overrides,
    },
    include: { characters: true },
  });
  createdOrders.push(order.id);

  const providers = [new FakeFlow2StoryProvider("gemini-helium")];
  const input = {
    occasion: "birthday",
    styleId: "manga",
    pageCount: order.pageCount ?? 2,
    locale: "ru" as const,
    heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
    wishes: "История о любви",
  };
  await runFlow2StoryJob(order.id, 1, input, { providers });
  return order;
}

type TestOrder = Awaited<ReturnType<typeof makeOrderWithStory>>;

async function makePaidWithCover(order: TestOrder) {
  const coverProviders = [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")];
  const coverResult = await runFlow2CoverJob(order.id, { providers: coverProviders });
  await db.order.update({ where: { id: order.id }, data: { status: "PAID" } });
  return coverResult;
}

beforeAll(async () => {
  process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
  ({ db } = await import("../src/lib/db"));
  ({ storage } = await import("../src/lib/storage"));
  const flow2 = await import("../src/lib/flow2");
  runFlow2StoryJob = flow2.runFlow2StoryJob;
  FakeFlow2StoryProvider = flow2.FakeFlow2StoryProvider;
  runFlow2CoverJob = flow2.runFlow2CoverJob;
  runFlow2FullJob = flow2.runFlow2FullJob;
  FakeFlow2ImageProvider = flow2.FakeFlow2ImageProvider;
  ({ POST: previewPost } = await import("../src/app/api/drafts/[id]/preview/route"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.adminEvent.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.generation.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.comicRevision.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.page.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.$executeRaw`DELETE FROM pgboss.job WHERE data->>${"orderId"} = ${id}`.catch(() => {});
    await db.jobOutbox.deleteMany({ where: { payload: { path: ["orderId"], equals: id } } });
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.previewQuota.deleteMany({ where: { subject: { in: ["ip:1.2.3.4", "ip:5.6.7.8", "ip:9.8.7.6", "ip:198.51.100.101"] } } });
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
  if (originalTrustedHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
  else process.env.TRUSTED_CLIENT_IP_HEADER = originalTrustedHeader;
});

describe("integration: VLM retry via runFlow2FullJob", () => {
  it("VLM pass immediate = 1 generate per page", async () => {
    const order = await makeOrderWithStory();
    const coverResult = await makePaidWithCover(order);

    const mockReviewer = {
      review: vi.fn().mockResolvedValue({
        result: { pass: true, issues: [], reason: "all clear" },
        requestId: "vlm-req-1",
        costRub: 0.5,
      }),
    };

    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const result = await runFlow2FullJob(order.id, coverResult.revision, {
      provider,
      vlmReviewer: mockReviewer,
    });

    expect(result.status).toBe("ready");
    // 1 generate per page (no retries)
    expect(provider.calls).toBe(order.pageCount!);
  }, 30000);

  it("VLM fail then pass = 2 generates per page with retryInstruction", async () => {
    const order = await makeOrderWithStory({ pageCount: 1 });
    const coverResult = await makePaidWithCover(order);

    let callCount = 0;
    const mockReviewer = {
      review: vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          return {
            result: { pass: false, issues: ["text overlaps face"], reason: "overlap detected" },
            requestId: "vlm-req-1",
            costRub: 0.5,
          };
        }
        return {
          result: { pass: true, issues: [], reason: "fixed" },
          requestId: "vlm-req-2",
          costRub: 0.5,
        };
      }),
    };

    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const result = await runFlow2FullJob(order.id, coverResult.revision, {
      provider,
      vlmReviewer: mockReviewer,
    });

    expect(result.status).toBe("ready");
    // 2 generates for 1 page (1 retry)
    expect(provider.calls).toBe(2);

    // Check that retryInstruction was in the second prompt
    const secondPrompt = provider.inputs[1]?.prompt;
    expect(secondPrompt).toContain("RETRY INSTRUCTION");
  }, 30000);

  it("VLM B fail then pass regenerates the page", async () => {
    const order = await makeOrderWithStory({ pageCount: 1 });
    const coverResult = await makePaidWithCover(order);
    let stageBCalls = 0;
    const mockReviewer = {
      review: vi.fn().mockImplementation(async (_image: string, stage: "A" | "B") => {
        if (stage === "A") return { result: { pass: true, issues: [], reason: "raw clear" }, requestId: "vlm-a", costRub: 0.2 };
        stageBCalls += 1;
        return {
          result: stageBCalls === 1
            ? { pass: false, issues: ["text is clipped"], reason: "clipped text" }
            : { pass: true, issues: [], reason: "fixed" },
          requestId: `vlm-b-${stageBCalls}`,
          costRub: 0.3,
        };
      }),
    };
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");

    const result = await runFlow2FullJob(order.id, coverResult.revision, { provider, vlmReviewer: mockReviewer });

    expect(result.status).toBe("ready");
    expect(provider.calls).toBe(2);
    expect(mockReviewer.review.mock.calls.map((call) => call[1])).toEqual(["B", "B"]);
    expect(provider.inputs[1]?.prompt).toContain("text is clipped");
    const generation = await db.generation.findFirstOrThrow({ where: { orderId: order.id, kind: "PANEL" } });
    const meta = generation.requestMeta as { vlm: Array<{ stage: string }> };
    expect(meta.vlm).toHaveLength(2);
    expect(meta.vlm.map((entry) => entry.stage)).toEqual(["B", "B"]);
  }, 30000);

  it("unresolved VLM issues after retries record a warning without changing PNG", async () => {
    const order = await makeOrderWithStory({ pageCount: 1 });
    const coverResult = await makePaidWithCover(order);
    const mockReviewer = {
      review: vi.fn().mockResolvedValue({ result: { pass: false, issues: ["text is clipped"], reason: "clipped" }, requestId: "vlm-b", costRub: 0.3 }),
    };
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");

    const result = await runFlow2FullJob(order.id, coverResult.revision, { provider, vlmReviewer: mockReviewer });

    expect(result.status).toBe("ready");
    expect(provider.calls).toBe(2);
    const generation = await db.generation.findFirstOrThrow({ where: { orderId: order.id, kind: "PANEL" } });
    expect(JSON.stringify(generation.requestMeta)).toContain("Quality checks did not pass");
    const raw = await storage().get(`orders/${order.id}/full/r${coverResult.revision}/raw/page-1.png`);
    const final = await storage().get(`orders/${order.id}/full/r${coverResult.revision}/page-1.png`);
    expect(final!.equals(raw!)).toBe(true);
  }, 30000);

  it("VLM reviewer timeout = order ready with vlm_qa_unavailable", async () => {
    const order = await makeOrderWithStory();
    const coverResult = await makePaidWithCover(order);

    const mockReviewer = {
      review: vi.fn().mockRejectedValue(new Error("VLM timeout")),
    };

    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const result = await runFlow2FullJob(order.id, coverResult.revision, {
      provider,
      vlmReviewer: mockReviewer,
    });

    expect(result.status).toBe("ready");
    // Only 1 generate per page (no retry on VLM error, fail-open)
    expect(provider.calls).toBe(order.pageCount!);

    // Check AdminEvent created
    const events = await db.adminEvent.findMany({
      where: { orderId: order.id, eventType: "vlm_qa_unavailable" },
    });
    expect(events.length).toBeGreaterThan(0);
  }, 30000);
});

describe("integration: preview quota", () => {
  it("429 when quota exceeded", async () => {
    const order = await makeOrderWithStory();
    const req = (ip: string) => new Request("http://test.local", {
      method: "POST",
      headers: {
        "x-draft-token": order.guestToken,
        "x-nginx-client-ip": ip,
        "x-forwarded-for": ip,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });

    // Set low quota for test
    const origIpLimit = process.env.PREVIEW_QUOTA_IP_PER_MONTH;
    process.env.PREVIEW_QUOTA_IP_PER_MONTH = "1";

    const first = await previewPost(req("1.2.3.4"), { params: Promise.resolve({ id: order.id }) });
    expect(first.status).toBe(202);

    // Reset order to DRAFT for second attempt
    await db.order.update({ where: { id: order.id }, data: { previewStep: "not_started", status: "DRAFT" } });

    const second = await previewPost(req("1.2.3.4"), { params: Promise.resolve({ id: order.id }) });
    expect(second.status).toBe(429);
    const body = await second.json() as { error?: string };
    expect(body.error).toBe("preview_quota_exceeded");

    restoreEnv("PREVIEW_QUOTA_IP_PER_MONTH", origIpLimit);
  });

  it("no quota record when rejected", async () => {
    const order = await makeOrderWithStory();
    const req = (ip: string) => new Request("http://test.local", {
      method: "POST",
      headers: {
        "x-draft-token": order.guestToken,
        "x-nginx-client-ip": ip,
        "x-forwarded-for": ip,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });

    const origIpLimit = process.env.PREVIEW_QUOTA_IP_PER_MONTH;
    process.env.PREVIEW_QUOTA_IP_PER_MONTH = "0";

    const response = await previewPost(req("5.6.7.8"), { params: Promise.resolve({ id: order.id }) });
    expect(response.status).toBe(429);

    // No quota record should be created
    const count = await db.previewQuota.count({
      where: { subject: "ip:5.6.7.8" },
    });
    expect(count).toBe(0);

    restoreEnv("PREVIEW_QUOTA_IP_PER_MONTH", origIpLimit);
  });

  it("parallel requests cannot bypass the IP quota", async () => {
    const [firstOrder, secondOrder] = await Promise.all([makeOrderWithStory(), makeOrderWithStory()]);
    const origIpLimit = process.env.PREVIEW_QUOTA_IP_PER_MONTH;
    process.env.PREVIEW_QUOTA_IP_PER_MONTH = "1";
    const requestFor = (order: TestOrder) => new Request("http://test.local", {
      method: "POST",
      headers: { "x-draft-token": order.guestToken, "x-nginx-client-ip": "9.8.7.6", "x-forwarded-for": "9.8.7.6", "content-type": "application/json" },
      body: JSON.stringify({}),
    });

    const responses = await Promise.all([
      previewPost(requestFor(firstOrder), { params: Promise.resolve({ id: firstOrder.id }) }),
      previewPost(requestFor(secondOrder), { params: Promise.resolve({ id: secondOrder.id }) }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([202, 429]);
    expect(await db.previewQuota.count({ where: { subject: "ip:9.8.7.6" } })).toBe(1);
    restoreEnv("PREVIEW_QUOTA_IP_PER_MONTH", origIpLimit);
  });

  it("spoofed X-Forwarded-For does not bypass the trusted-IP quota", async () => {
    const order = await makeOrderWithStory();
    const originalHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
    process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
    const actualIp = "198.51.100.101";
    const spoofedIps = ["203.0.113.101", "203.0.113.102"];
    const requestFor = (spoofedIp: string) => new Request("http://test.local", {
      method: "POST",
      headers: {
        "x-draft-token": order.guestToken,
        "x-nginx-client-ip": actualIp,
        "x-forwarded-for": spoofedIp,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });

    try {
      const originalLimit = process.env.PREVIEW_QUOTA_IP_PER_MONTH;
      process.env.PREVIEW_QUOTA_IP_PER_MONTH = "1";
      const first = await previewPost(requestFor(spoofedIps[0]!), { params: Promise.resolve({ id: order.id }) });
      expect(first.status).toBe(202);
      await db.order.update({ where: { id: order.id }, data: { previewStep: "not_started", status: "DRAFT" } });
      const second = await previewPost(requestFor(spoofedIps[1]!), { params: Promise.resolve({ id: order.id }) });
      expect(second.status).toBe(429);
      expect(await db.previewQuota.count({ where: { subject: `ip:${actualIp}` } })).toBe(1);
      expect(await db.previewQuota.count({ where: { subject: { in: spoofedIps.map((ip) => `ip:${ip}`) } } })).toBe(0);
      restoreEnv("PREVIEW_QUOTA_IP_PER_MONTH", originalLimit);
    } finally {
      restoreEnv("TRUSTED_CLIENT_IP_HEADER", originalHeader);
      await db.previewQuota.deleteMany({ where: { subject: { in: [actualIp, ...spoofedIps].map((ip) => `ip:${ip}`) } } });
    }
  });
});

describe("integration: captcha", () => {
  it("403 captcha_failed when secret set but no token", async () => {
    const order = await makeOrderWithStory();
    const origSecret = process.env.YANDEX_SMARTCAPTCHA_SECRET;
    process.env.YANDEX_SMARTCAPTCHA_SECRET = "test-secret";

    const req = new Request("http://test.local", {
      method: "POST",
      headers: {
        "x-draft-token": order.guestToken,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });

    const response = await previewPost(req, { params: Promise.resolve({ id: order.id }) });
    expect(response.status).toBe(403);
    const body = await response.json() as { error?: string };
    expect(body.error).toBe("captcha_failed");

    restoreEnv("YANDEX_SMARTCAPTCHA_SECRET", origSecret);
  });

  it("rejects a token when SmartCaptcha server validation fails", async () => {
    const order = await makeOrderWithStory();
    const origSecret = process.env.YANDEX_SMARTCAPTCHA_SECRET;
    process.env.YANDEX_SMARTCAPTCHA_SECRET = "test-secret";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: "failed" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await previewPost(new Request("http://test.local", {
      method: "POST",
      headers: { "x-draft-token": order.guestToken, "content-type": "application/json" },
      body: JSON.stringify({ captchaToken: "invalid-token" }),
    }), { params: Promise.resolve({ id: order.id }) });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "captcha_failed" });
    expect(fetchMock).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
    restoreEnv("YANDEX_SMARTCAPTCHA_SECRET", origSecret);
  });

  it("skip captcha when no secret", async () => {
    const order = await makeOrderWithStory();
    const origSecret = process.env.YANDEX_SMARTCAPTCHA_SECRET;
    delete process.env.YANDEX_SMARTCAPTCHA_SECRET;

    const req = new Request("http://test.local", {
      method: "POST",
      headers: {
        "x-draft-token": order.guestToken,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });

    const response = await previewPost(req, { params: Promise.resolve({ id: order.id }) });
    // Should not be 403 (captcha check skipped)
    expect(response.status).not.toBe(403);

    restoreEnv("YANDEX_SMARTCAPTCHA_SECRET", origSecret);
  });
});
