import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createFileScriptStreamSink } from "../src/lib/generation/script-stream-store";
import type {
  AITunnelStreamStart,
  AITunnelStreamChunk,
  AITunnelStreamComplete,
  AITunnelStreamFailure,
} from "../src/lib/aitunnel-stream";

async function makeTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "script-stream-store-"));
}

function baseStart(): AITunnelStreamStart {
  return {
    modelId: "gpt-6.2-sol",
    endpoint: "https://api.example.com/v1",
    path: "/chat/completions",
    timeoutMs: 60_000,
    startedAt: "2026-01-01T00:00:00.000Z",
  };
}

function chunk(index: number, receivedAt: string, totalBytes: number): AITunnelStreamChunk {
  return { index, receivedAt, totalBytes };
}

function baseComplete(overrides: Partial<AITunnelStreamComplete> = {}): AITunnelStreamComplete {
  return {
    requestId: "req-123",
    finishReason: "stop",
    usage: { prompt_tokens: 100, completion_tokens: 50 },
    costRub: 0.05,
    firstChunkAt: "2026-01-01T00:00:01.000Z",
    lastChunkAt: "2026-01-01T00:00:05.000Z",
    chunkCount: 3,
    bytes: 42,
    ...overrides,
  };
}

function baseFailure(overrides: Partial<AITunnelStreamFailure> = {}): AITunnelStreamFailure {
  return {
    requestId: "req-456",
    errorCode: "TIMEOUT",
    message: "Request timed out",
    firstChunkAt: "2026-01-01T00:00:01.000Z",
    lastChunkAt: "2026-01-01T00:00:03.000Z",
    chunkCount: 2,
    bytes: 20,
    ...overrides,
  };
}

describe("createFileScriptStreamSink", () => {
  it("creates directory with metadata.json and response.partial.txt on start", async () => {
    const dir = await makeTempDir();
    const sink = createFileScriptStreamSink(dir);

    await sink.start(baseStart());

    const meta = JSON.parse(await readFile(join(dir, "metadata.json"), "utf-8"));
    expect(meta.status).toBe("running");
    expect(meta.modelId).toBe("gpt-6.2-sol");
    expect(meta.endpoint).toBe("https://api.example.com/v1");
    expect(meta.path).toBe("/chat/completions");
    expect(meta.timeoutMs).toBe(60_000);
    expect(meta.startedAt).toBe("2026-01-01T00:00:00.000Z");
    expect(meta.chunkCount).toBe(0);
    expect(meta.bytes).toBe(0);

    const partial = await readFile(join(dir, "response.partial.txt"), "utf-8");
    expect(partial).toBe("");
  });

  it("accumulates incremental chunks into partial text and metadata", async () => {
    const dir = await makeTempDir();
    const sink = createFileScriptStreamSink(dir);

    await sink.start(baseStart());

    await sink.append("Hello ", chunk(0, "2026-01-01T00:00:01.000Z", 6));
    await sink.append("world", chunk(1, "2026-01-01T00:00:02.000Z", 11));
    await sink.append("!", chunk(2, "2026-01-01T00:00:03.000Z", 12));

    const partial = await readFile(join(dir, "response.partial.txt"), "utf-8");
    expect(partial).toBe("Hello world!");

    const meta = JSON.parse(await readFile(join(dir, "metadata.json"), "utf-8"));
    expect(meta.status).toBe("running");
    expect(meta.chunkCount).toBe(3);
    expect(meta.bytes).toBe(12);
    expect(meta.firstChunkAt).toBe("2026-01-01T00:00:01.000Z");
    expect(meta.lastChunkAt).toBe("2026-01-01T00:00:03.000Z");
  });

  it("preserves partial text after fail", async () => {
    const dir = await makeTempDir();
    const sink = createFileScriptStreamSink(dir);

    await sink.start(baseStart());
    await sink.append("partial text ", chunk(0, "2026-01-01T00:00:01.000Z", 13));
    await sink.append("here", chunk(1, "2026-01-01T00:00:02.000Z", 17));

    await sink.fail(baseFailure());

    const partial = await readFile(join(dir, "response.partial.txt"), "utf-8");
    expect(partial).toBe("partial text here");

    const meta = JSON.parse(await readFile(join(dir, "metadata.json"), "utf-8"));
    expect(meta.status).toBe("failed");
    expect(meta.errorCode).toBe("TIMEOUT");
    expect(meta.errorMessage).toBe("Request timed out");
    expect(meta.requestId).toBe("req-456");
  });

  it("repeated complete does not duplicate response.raw or change metadata", async () => {
    const dir = await makeTempDir();
    const sink = createFileScriptStreamSink(dir);

    await sink.start(baseStart());
    await sink.append("chunk1", chunk(0, "2026-01-01T00:00:01.000Z", 6));
    await sink.append("chunk2", chunk(1, "2026-01-01T00:00:02.000Z", 12));

    await sink.complete(baseComplete());

    const partialAfterFirst = await readFile(join(dir, "response.partial.txt"), "utf-8");
    const metaAfterFirst = JSON.parse(await readFile(join(dir, "metadata.json"), "utf-8"));
    const responseAfterFirst = JSON.parse(await readFile(join(dir, "response.json"), "utf-8"));
    expect(await readFile(join(dir, "response.full.txt"), "utf-8")).toBe("chunk1chunk2");

    await sink.complete(baseComplete());

    const partialAfterSecond = await readFile(join(dir, "response.partial.txt"), "utf-8");
    const metaAfterSecond = JSON.parse(await readFile(join(dir, "metadata.json"), "utf-8"));
    const responseAfterSecond = JSON.parse(await readFile(join(dir, "response.json"), "utf-8"));

    expect(partialAfterSecond).toBe(partialAfterFirst);
    expect(metaAfterSecond).toEqual(metaAfterFirst);
    expect(responseAfterSecond).toEqual(responseAfterFirst);

    expect(metaAfterFirst.status).toBe("complete");
    expect(metaAfterFirst.requestId).toBe("req-123");
    expect(metaAfterFirst.finishReason).toBe("stop");
    expect(metaAfterFirst.costRub).toBe(0.05);
    expect(metaAfterFirst.chunkCount).toBe(3);
    expect(metaAfterFirst.bytes).toBe(42);
  });

  it("start throws when directory already has a marker file", async () => {
    const dir = await makeTempDir();

    await writeFile(join(dir, ".stream-sink"), "", { flag: "wx" });

    const sink = createFileScriptStreamSink(dir);
    await expect(sink.start(baseStart())).rejects.toThrow();
  });

  it("does not store prompt, API key, or Authorization in metadata", async () => {
    const dir = await makeTempDir();
    const sink = createFileScriptStreamSink(dir);

    await sink.start(baseStart());
    await sink.append("some text", chunk(0, "2026-01-01T00:00:01.000Z", 9));
    await sink.complete(baseComplete());

    const meta = JSON.parse(await readFile(join(dir, "metadata.json"), "utf-8"));

    expect(meta).not.toHaveProperty("prompt");
    expect(meta).not.toHaveProperty("apiKey");
    expect(meta).not.toHaveProperty("api_key");
    expect(meta).not.toHaveProperty("authorization");
    expect(meta).not.toHaveProperty("Authorization");
    expect(meta).not.toHaveProperty("token");
    expect(meta).not.toHaveProperty("secret");

    const raw = await readFile(join(dir, "metadata.json"), "utf-8");
    const parsed = JSON.parse(raw);
    expect(parsed).not.toHaveProperty("prompt");
    expect(parsed).not.toHaveProperty("apiKey");
    expect(parsed).not.toHaveProperty("api_key");
    expect(parsed).not.toHaveProperty("authorization");
    expect(parsed).not.toHaveProperty("Authorization");
    expect(parsed).not.toHaveProperty("token");
    expect(parsed).not.toHaveProperty("secret");
    expect(raw.toLowerCase()).not.toContain("apikey");
    expect(raw.toLowerCase()).not.toContain("authorization");
  });

  it("fail preserves safe diagnostics and strips sensitive fields", async () => {
    const dir = await makeTempDir();
    const sink = createFileScriptStreamSink(dir);

    await sink.start(baseStart());
    await sink.append("data", chunk(0, "2026-01-01T00:00:01.000Z", 4));

    await sink.fail(
      baseFailure({
        diagnostics: {
          retryCount: 3,
          lastStatus: 504,
          apiKey: "sk-secret-123",
          authorization: "Bearer token-xyz",
          nested: {
            prompt: "should be stripped",
            safeField: "kept",
          },
        },
      }),
    );

    const meta = JSON.parse(await readFile(join(dir, "metadata.json"), "utf-8"));
    expect(meta.status).toBe("failed");
    expect(meta.diagnostics).toBeDefined();
    expect(meta.diagnostics.retryCount).toBe(3);
    expect(meta.diagnostics.lastStatus).toBe(504);
    expect(meta.diagnostics.nested.safeField).toBe("kept");
    expect(meta.diagnostics.apiKey).toBeUndefined();
    expect(meta.diagnostics.authorization).toBeUndefined();
    expect(meta.diagnostics.nested.prompt).toBeUndefined();
  });

  it("terminal metadata survives a later validation failure", async () => {
    const dir = await makeTempDir();
    const sink = createFileScriptStreamSink(dir);
    await sink.start(baseStart());
    await sink.append("data", chunk(0, "2026-01-01T00:00:01.000Z", 4));
    await sink.terminal(baseComplete());
    await sink.fail(baseFailure({ requestId: null, errorCode: "validation_failed" }));
    const meta = JSON.parse(await readFile(join(dir, "metadata.json"), "utf-8"));
    expect(meta.status).toBe("failed");
    expect(meta.requestId).toBe("req-123");
    expect(meta.finishReason).toBe("stop");
    expect(meta.usage).toEqual({ prompt_tokens: 100, completion_tokens: 50 });
    expect(meta.costRub).toBe(0.05);
    expect(await readFile(join(dir, "response.full.txt"), "utf-8")).toBe("data");
  });

  it("complete after fail is a no-op", async () => {
    const dir = await makeTempDir();
    const sink = createFileScriptStreamSink(dir);

    await sink.start(baseStart());
    await sink.append("text", chunk(0, "2026-01-01T00:00:01.000Z", 4));
    await sink.fail(baseFailure());

    const metaAfterFail = JSON.parse(await readFile(join(dir, "metadata.json"), "utf-8"));

    await sink.complete(baseComplete());

    const metaAfterComplete = JSON.parse(await readFile(join(dir, "metadata.json"), "utf-8"));
    expect(metaAfterComplete).toEqual(metaAfterFail);
    expect(metaAfterComplete.status).toBe("failed");
  });

  it("duplicate chunk index is not appended twice", async () => {
    const dir = await makeTempDir();
    const sink = createFileScriptStreamSink(dir);

    await sink.start(baseStart());
    await sink.append("hello", chunk(0, "2026-01-01T00:00:01.000Z", 5));
    await sink.append("hello", chunk(0, "2026-01-01T00:00:01.000Z", 5));

    const partial = await readFile(join(dir, "response.partial.txt"), "utf-8");
    expect(partial).toBe("hello");
  });

  it("response.json is written only once on repeated complete", async () => {
    const dir = await makeTempDir();
    const sink = createFileScriptStreamSink(dir);

    await sink.start(baseStart());
    await sink.append("data", chunk(0, "2026-01-01T00:00:01.000Z", 4));

    await sink.complete(baseComplete());

    const filesAfterFirst = await readdir(dir);
    const responseCountAfterFirst = filesAfterFirst.filter((f) => f === "response.json").length;
    expect(responseCountAfterFirst).toBe(1);

    await sink.complete(baseComplete());

    const filesAfterSecond = await readdir(dir);
    const responseCountAfterSecond = filesAfterSecond.filter((f) => f === "response.json").length;
    expect(responseCountAfterSecond).toBe(1);
  });
});
