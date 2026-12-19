import { afterEach, describe, expect, it, vi } from "vitest";
import type { AITunnelStreamSink } from "../src/lib/aitunnel-stream";
import { COMIC_SCRIPT_MODEL, AitunnelComicScriptWriter, buildComicScriptMessages } from "../src/lib/generation/script-writer";
import { fakeScript, writerInput } from "./script-fixture";

afterEach(() => {
  delete process.env.AITUNNEL_LIVE;
  delete process.env.AITUNNEL_API_KEY;
  delete process.env.AITUNNEL_BASE_URL;
  delete process.env.AITUNNEL_FALLBACK_BASE_URL;
  vi.unstubAllGlobals();
});

function liveEnv() {
  process.env.AITUNNEL_LIVE = "1";
  process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
  process.env.AITUNNEL_API_KEY = "test-only-key";
  process.env.AITUNNEL_BASE_URL = "http://test.local";
  process.env.AITUNNEL_FALLBACK_BASE_URL = "http://fallback.local";
}

function memorySink() {
  const deltas: string[] = [];
  const completed: unknown[] = [];
  const failed: unknown[] = [];
  const sink: AITunnelStreamSink = {
    start: vi.fn(async () => {}),
    append: vi.fn(async (delta: string) => { deltas.push(delta); }),
    terminal: vi.fn(async () => {}),
    complete: vi.fn(async (meta) => { completed.push(meta); }),
    fail: vi.fn(async (meta) => { failed.push(meta); }),
  };
  return { sink, deltas, completed, failed };
}

function sseResponse(parts: string[], finishReason = "stop") {
  const encoder = new TextEncoder();
  const events = [
    ...parts.map((content) => `data: ${JSON.stringify({ id: "fake-gpt-request", choices: [{ delta: { content } }] })}\n\n`),
    `data: ${JSON.stringify({ id: "fake-gpt-request", choices: [{ delta: {}, finish_reason: finishReason }], usage: { cost_rub: 0 } })}\n\n`,
    "data: [DONE]\n\n",
  ];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(event));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream", "x-request-id": "fake-gpt-request" } });
}

describe("server-only gpt-6.2-sol ComicScriptWriter", () => {
  it("использует точный ID без Aion fallback и не передаёт фото, signed URL или ключи", () => {
    expect(COMIC_SCRIPT_MODEL).toBe("gpt-6.2-sol");
    expect(() => new AitunnelComicScriptWriter()).toThrow("Explicit server start");
    process.env.AITUNNEL_LIVE = "0";
    expect(() => new AitunnelComicScriptWriter({ explicitStart: true })).toThrow("AITUNNEL_LIVE");
    const serialized = buildComicScriptMessages(writerInput()).map((message) => message.content).join("\n");
    expect(serialized).not.toContain("private-photo-key");
    expect(serialized).not.toContain("signed");
    expect(serialized).not.toContain("https://");
    expect(serialized).toContain('"hasPhotoReference":true');
    expect(serialized).toContain("Джесика");
    expect(serialized).toContain("С любовью");
  });

  it("собирает streaming, валидирует через Zod и делает один HTTP-запрос", async () => {
    liveEnv();
    const script = await fakeScript();
    const json = JSON.stringify(script);
    const parts = [json.slice(0, 100), json.slice(100, 5000), json.slice(5000)];
    const fetchMock = vi.fn().mockResolvedValue(sseResponse(parts));
    vi.stubGlobal("fetch", fetchMock);
    const { sink, deltas, completed, failed } = memorySink();
    const result = await new AitunnelComicScriptWriter({ explicitStart: true }).write(writerInput(), { sink });
    expect(result.modelId).toBe("gpt-6.2-sol");
    expect(result.script.pages).toHaveLength(20);
    expect(result.requestId).toBe("fake-gpt-request");
    expect(deltas.join("")).toBe(json);
    expect(completed).toHaveLength(1);
    expect(failed).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
    expect(body.model).toBe("gpt-6.2-sol");
    expect(body.stream).toBe(true);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.max_tokens).toBe(65_536);
    expect(body.temperature).toBeUndefined();
  });

  it("Markdown, length и невалидная структура останавливают pipeline без повтора и complete", async () => {
    liveEnv();
    for (const invalid of [sseResponse(["```json\n{}\n```"]), sseResponse(["{}"], "length"), sseResponse(["{}"])]) {
      const fetchMock = vi.fn().mockResolvedValue(invalid);
      vi.stubGlobal("fetch", fetchMock);
      const { sink, completed, failed } = memorySink();
      await expect(new AitunnelComicScriptWriter({ explicitStart: true }).write(writerInput(), { sink })).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(completed).toHaveLength(0);
      expect(failed).toHaveLength(1);
      vi.unstubAllGlobals();
    }
  });
});
