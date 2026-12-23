import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-agent-contour-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-agent-contour";
process.env.GENERATION_PROVIDER = "fake";
process.env.PAYMENT_PROVIDER = "fake";
process.env.AITUNNEL_LIVE = "0";

let db: typeof import("../src/lib/db").db;
let storage: typeof import("../src/lib/storage").storage;
let runFlow2StoryJob: typeof import("../src/lib/flow2").runFlow2StoryJob;
let runFlow2CoverJob: typeof import("../src/lib/flow2").runFlow2CoverJob;
let runFlow2FullJob: typeof import("../src/lib/flow2").runFlow2FullJob;
let FakeFlow2StoryProvider: typeof import("../src/lib/flow2").FakeFlow2StoryProvider;
let FakeFlow2ImageProvider: typeof import("../src/lib/flow2").FakeFlow2ImageProvider;
let hashComicScript: typeof import("../src/lib/generation/script-normalize").hashComicScript;
let productionProfileFromRevision: typeof import("../src/lib/generation/profile").productionProfileFromRevision;

let orderId: string | undefined;

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ storage } = await import("../src/lib/storage"));
  ({ runFlow2StoryJob, runFlow2CoverJob, runFlow2FullJob, FakeFlow2StoryProvider, FakeFlow2ImageProvider } = await import("../src/lib/flow2"));
  ({ hashComicScript } = await import("../src/lib/generation/script-normalize"));
  ({ productionProfileFromRevision } = await import("../src/lib/generation/profile"));
});

afterAll(async () => {
  if (orderId) {
    await db.adminEvent.deleteMany({ where: { orderId } }).catch(() => {});
    await db.generation.deleteMany({ where: { orderId } }).catch(() => {});
    await db.order.delete({ where: { id: orderId } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("agent contour with fake providers", () => {
  it("keeps script hashes stable when JSON object key order changes", () => {
    expect(hashComicScript({ title: "A", page: { x: 1, y: 2 }, panels: [1, 2] })).toBe(
      hashComicScript({ panels: [1, 2], page: { y: 2, x: 1 }, title: "A" }),
    );
  });

  it("normalizes floating-point noise removed by PostgreSQL JSONB", () => {
    expect(hashComicScript({ width: 0.18000000000000002 })).toBe(hashComicScript({ width: 0.18 }));
  });

  it("runs draft → story → cover → full → PDF with matching models, hashes, costs and VLM results", async () => {
    const draft = await db.order.create({
      data: {
        guestToken: `test-contour-${Date.now()}`,
        status: "DRAFT",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 2,
      },
    });
    orderId = draft.id;
    expect(draft.status).toBe("DRAFT");

    const storyProvider = new FakeFlow2StoryProvider("gemini-helium");
    const originalStoryWrite = storyProvider.write.bind(storyProvider);
    storyProvider.write = async (input) => ({
      ...await originalStoryWrite(input),
      requestId: "story-fake-req",
      costRub: 3.25,
    });
    const story = await runFlow2StoryJob(draft.id, 1, {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 2,
      locale: "ru",
      heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
      wishes: "История о любви",
    }, { providers: [storyProvider] });
    expect(story.status).toBe("story_ready");
    expect(story.script).toBeTruthy();
    expect(story.scriptHash).toBe(hashComicScript(story.script!));
    expect(story.modelId).toBe("gemini-helium");
    expect(story.costRub).toBe(3.25);
    const savedStory = await db.order.findUniqueOrThrow({ where: { id: draft.id }, select: { storyJson: true } });
    const savedScript = (savedStory.storyJson as unknown as { script: unknown }).script;
    expect(hashComicScript(savedScript)).toBe(story.scriptHash);

    const imageProvider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalImageGenerate = imageProvider.generate.bind(imageProvider);
    imageProvider.generate = async (input) => ({
      ...await originalImageGenerate(input),
      requestId: `image-fake-${input.pageNumber}`,
      costRub: input.pageNumber === 0 ? 12.5 : 13.5,
    });
    let vlmCall = 0;
    const reviewer = {
      review: vi.fn(async (_image: string, stage: "A" | "B") => {
        vlmCall += 1;
        return {
          result: { pass: true, issues: [], reason: `${stage}: all checks passed` },
          requestId: `vlm-fake-${vlmCall}`,
          costRub: 0.5,
        };
      }),
    };

    const cover = await runFlow2CoverJob(draft.id, { providers: [imageProvider], vlmReviewer: reviewer });
    expect(cover.status).toBe("cover_ready");
    expect(cover.modelId).toBe("gpt-image-2.6-sunburst");
    const coverRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: draft.id, revision: cover.revision } },
    });
    const coverProfile = productionProfileFromRevision(coverRevision.profileJson);
    expect(coverProfile.modelId).toBe("gpt-image-2.6-sunburst");
    expect(coverProfile.scriptHash).toBe(story.scriptHash);
    expect(hashComicScript(coverProfile.script!)).toBe(story.scriptHash);

    await db.order.update({ where: { id: draft.id }, data: { status: "PAID" } });
    const full = await runFlow2FullJob(draft.id, cover.revision, {
      provider: imageProvider,
      vlmReviewer: reviewer,
    });
    expect(full.status).toBe("ready");
    expect(full.modelId).toBe(cover.modelId);

    const finalOrder = await db.order.findUniqueOrThrow({ where: { id: draft.id } });
    const finalRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: draft.id, revision: cover.revision } },
    });
    expect(finalOrder.status).toBe("READY");
    expect(finalRevision.status).toBe("ready");
    expect(finalOrder.pdfKey).toBeTruthy();

    const pages = await db.page.findMany({ where: { orderId: draft.id }, orderBy: { number: "asc" } });
    expect(pages.map((page) => page.number)).toEqual([0, 1, 2]);
    expect(pages.every((page) => !!page.renderKey)).toBe(true);
    const pdf = await storage().get(finalOrder.pdfKey!);
    expect(pdf).toBeTruthy();
    const pdfSource = pdf!.toString("latin1");
    expect(pdf!.subarray(0, 8).toString("ascii")).toBe("%PDF-1.4");
    expect(pdfSource).toContain("/Count 3");
    expect(pdfSource.match(/\/Type \/Page(?!s)/g)).toHaveLength(3);
    expect(pdfSource.match(/\/Subtype \/Image/g)).toHaveLength(3);

    const generations = await db.generation.findMany({ where: { orderId: draft.id } });
    const totalCostRub = generations.reduce((sum, row) => sum + Number(row.costRub ?? 0), 0);
    expect(totalCostRub).toBeCloseTo(44.25, 8);
    expect(generations.filter((row) => row.kind === "TEXT_STORY").map((row) => row.model)).toEqual(["gemini-helium"]);
    expect(generations.filter((row) => row.kind === "VLM_QA")).toHaveLength(3);
    expect(generations.filter((row) => row.kind === "VLM_QA").every((row) => row.model === "gpt-5-mini" && row.status === "SUCCEEDED")).toBe(true);

    const imageRows = generations.filter((row) => row.kind === "COVER" || row.kind === "PANEL");
    expect(imageRows).toHaveLength(3);
    expect(imageRows.every((row) => row.model === "gpt-image-2.6-sunburst" && row.status === "SUCCEEDED")).toBe(true);
    for (const row of imageRows) {
      const meta = row.requestMeta as {
        profile?: { script?: Parameters<typeof hashComicScript>[0]; scriptHash?: string };
        vlm?: Array<{ pass?: boolean; issues?: string[] }>;
      };
      expect(meta.profile?.scriptHash).toBe(story.scriptHash);
      expect(hashComicScript(meta.profile!.script!)).toBe(story.scriptHash);
      expect(meta.vlm).toHaveLength(1);
      expect(meta.vlm![0]).toMatchObject({ pass: true, issues: [] });
    }
    expect(reviewer.review).toHaveBeenCalledTimes(3);

    console.log("AGENT_CONTOUR_RESULT", JSON.stringify({
      orderId: draft.id,
      path: ["DRAFT", story.status, cover.status, full.status, finalOrder.status],
      models: {
        story: story.modelId,
        image: cover.modelId,
        vlm: "gpt-5-mini",
      },
      scriptHash: story.scriptHash,
      generationRows: generations.length,
      vlmPassed: reviewer.review.mock.calls.length,
      totalCostRub: Number(totalCostRub.toFixed(2)),
      pdfPages: pages.length,
      pdfBytes: pdf!.length,
      pdfSha256: createHash("sha256").update(pdf!).digest("hex"),
    }));
  }, 30_000);
});
