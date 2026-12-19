import { mkdir, readFile, writeFile, appendFile } from "node:fs/promises";
import { join } from "node:path";

import type {
  AITunnelStreamStart,
  AITunnelStreamChunk,
  AITunnelStreamComplete,
  AITunnelStreamFailure,
  AITunnelStreamSink,
} from "../aitunnel-stream";

export type ScriptStreamStatus = "running" | "terminal" | "complete" | "failed";

export type ScriptStreamMetadata = {
  status: ScriptStreamStatus;
  modelId: string;
  endpoint: string;
  path: string;
  timeoutMs: number;
  startedAt: string;
  firstChunkAt: string | null;
  lastChunkAt: string | null;
  chunkCount: number;
  bytes: number;
  requestId: string | null;
  finishReason: string | null;
  usage: Record<string, unknown> | null;
  costRub: number | null;
  completedAt: string | null;
  failedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
};

const SENSITIVE_KEYS = new Set([
  "prompt",
  "apikey",
  "api_key",
  "authorization",
  "auth",
  "token",
  "secret",
  "password",
  "credential",
  "credentials",
]);

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  for (const blocked of SENSITIVE_KEYS) {
    if (lower === blocked || lower.includes(blocked)) return true;
  }
  return false;
}

function sanitize(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(value)) {
    const cleaned = value.map((item) => sanitize(item)).filter((v) => v !== undefined);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  if (typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(k)) continue;
      const cleaned = sanitize(v);
      if (cleaned !== undefined) result[k] = cleaned;
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  return undefined;
}

async function writeOnce(filePath: string, content: string) {
  try {
    await writeFile(filePath, content, { flag: "wx" });
  } catch (error) {
    if ((error as { code?: string }).code !== "EEXIST") throw error;
  }
}

class FileScriptStreamSink implements AITunnelStreamSink {
  private finalized = false;
  private readonly writtenIndices = new Set<number>();
  private readonly directory: string;
  private byteCount = 0;
  private chunkCount = 0;

  constructor(directory: string) {
    this.directory = directory;
  }

  async start(meta: AITunnelStreamStart): Promise<void> {
    await mkdir(this.directory, { recursive: true });

    const metadata: ScriptStreamMetadata = {
      status: "running",
      modelId: meta.modelId,
      endpoint: meta.endpoint,
      path: meta.path,
      timeoutMs: meta.timeoutMs,
      startedAt: meta.startedAt,
      firstChunkAt: null,
      lastChunkAt: null,
      chunkCount: 0,
      bytes: 0,
      requestId: null,
      finishReason: null,
      usage: null,
      costRub: null,
      completedAt: null,
      failedAt: null,
      errorCode: null,
      errorMessage: null,
    };

    await writeFile(
      join(this.directory, "metadata.json"),
      JSON.stringify(metadata, null, 2),
      { flag: "wx" },
    );

    await writeFile(join(this.directory, "response.partial.txt"), "", {
      flag: "wx",
    });

    await writeFile(join(this.directory, ".stream-sink"), "", { flag: "wx" });
  }

  async append(delta: string, meta: AITunnelStreamChunk): Promise<void> {
    if (this.finalized) return;
    if (this.writtenIndices.has(meta.index)) return;

    await appendFile(join(this.directory, "response.partial.txt"), delta);

    this.writtenIndices.add(meta.index);
    this.chunkCount = meta.index >= this.chunkCount ? meta.index + 1 : this.chunkCount;
    this.byteCount += Buffer.byteLength(delta, "utf-8");

    let current: Partial<ScriptStreamMetadata> = {};
    try {
      const raw = await readFile(join(this.directory, "metadata.json"), "utf-8");
      current = JSON.parse(raw) as Partial<ScriptStreamMetadata>;
    } catch {
      // metadata not yet available — start from empty
    }

    if (current.status === "complete" || current.status === "failed") {
      this.finalized = true;
      return;
    }

    const updated: ScriptStreamMetadata = {
      status: "running",
      modelId: current.modelId ?? "",
      endpoint: current.endpoint ?? "",
      path: current.path ?? "",
      timeoutMs: current.timeoutMs ?? 0,
      startedAt: current.startedAt ?? "",
      firstChunkAt: current.firstChunkAt ?? meta.receivedAt,
      lastChunkAt: meta.receivedAt,
      chunkCount: this.chunkCount,
      bytes: this.byteCount,
      requestId: current.requestId ?? null,
      finishReason: current.finishReason ?? null,
      usage: current.usage ?? null,
      costRub: current.costRub ?? null,
      completedAt: current.completedAt ?? null,
      failedAt: current.failedAt ?? null,
      errorCode: current.errorCode ?? null,
      errorMessage: current.errorMessage ?? null,
    };

    await writeFile(
      join(this.directory, "metadata.json"),
      JSON.stringify(updated, null, 2),
    );
  }

  async terminal(meta: AITunnelStreamComplete): Promise<void> {
    if (this.finalized) return;
    const current = await this.readMetadata();
    if (!current || current.status === "complete" || current.status === "failed") {
      this.finalized = true;
      return;
    }
    if (current.status === "terminal") return;
    const fullResponse = await readFile(join(this.directory, "response.partial.txt"), "utf-8");
    await writeOnce(join(this.directory, "response.full.txt"), fullResponse);
    await writeOnce(join(this.directory, "terminal.json"), JSON.stringify(meta, null, 2));
    await writeFile(join(this.directory, "metadata.json"), JSON.stringify({
      ...current,
      status: "terminal",
      requestId: meta.requestId ?? current.requestId,
      finishReason: meta.finishReason,
      usage: meta.usage ?? null,
      costRub: meta.costRub,
      firstChunkAt: meta.firstChunkAt ?? current.firstChunkAt,
      lastChunkAt: meta.lastChunkAt ?? current.lastChunkAt,
      chunkCount: meta.chunkCount,
      bytes: meta.bytes,
      completedAt: meta.lastChunkAt,
    }, null, 2));
  }

  async complete(meta: AITunnelStreamComplete): Promise<void> {
    if (this.finalized) return;

    const current = await this.readMetadata();
    if (!current) {
      this.finalized = true;
      return;
    }
    if (current.status === "complete" || current.status === "failed") {
      this.finalized = true;
      return;
    }

    const fullResponse = await readFile(join(this.directory, "response.partial.txt"), "utf-8");
    await writeOnce(join(this.directory, "response.full.txt"), fullResponse);
    const responsePath = join(this.directory, "response.json");
    await writeOnce(responsePath, JSON.stringify({
      requestId: meta.requestId,
      finishReason: meta.finishReason,
      usage: meta.usage,
      costRub: meta.costRub,
      chunkCount: meta.chunkCount,
      bytes: meta.bytes,
    }, null, 2));

    const updated: ScriptStreamMetadata = {
      ...current,
      status: "complete",
      requestId: meta.requestId ?? current.requestId,
      finishReason: meta.finishReason,
      usage: meta.usage ?? null,
      costRub: meta.costRub,
      firstChunkAt: meta.firstChunkAt ?? current.firstChunkAt,
      lastChunkAt: meta.lastChunkAt ?? current.lastChunkAt,
      chunkCount: meta.chunkCount,
      bytes: meta.bytes,
      completedAt: meta.lastChunkAt,
    };

    await writeFile(
      join(this.directory, "metadata.json"),
      JSON.stringify(updated, null, 2),
    );

    this.finalized = true;
  }

  async fail(meta: AITunnelStreamFailure): Promise<void> {
    if (this.finalized) return;

    const current = await this.readMetadata();
    if (!current) {
      this.finalized = true;
      return;
    }
    if (current.status === "complete" || current.status === "failed") {
      this.finalized = true;
      return;
    }

    const safeDiagnostics =
      meta.diagnostics !== undefined ? sanitize(meta.diagnostics) : undefined;

    const updated: ScriptStreamMetadata = {
      ...current,
      status: "failed",
      requestId: meta.requestId ?? current.requestId,
      errorCode: meta.errorCode,
      errorMessage: meta.message,
      finishReason: meta.finishReason ?? current.finishReason,
      usage: meta.usage ?? current.usage,
      costRub: meta.costRub ?? current.costRub,
      firstChunkAt: meta.firstChunkAt ?? current.firstChunkAt,
      lastChunkAt: meta.lastChunkAt ?? current.lastChunkAt,
      chunkCount: meta.chunkCount,
      bytes: meta.bytes,
      failedAt: meta.lastChunkAt,
    };

    const metadataToWrite: ScriptStreamMetadata & { diagnostics?: unknown } =
      safeDiagnostics !== undefined
        ? { ...updated, diagnostics: safeDiagnostics }
        : updated;

    await writeFile(
      join(this.directory, "metadata.json"),
      JSON.stringify(metadataToWrite, null, 2),
    );

    this.finalized = true;
  }

  private async readMetadata(): Promise<ScriptStreamMetadata | null> {
    try {
      const raw = await readFile(join(this.directory, "metadata.json"), "utf-8");
      return JSON.parse(raw) as ScriptStreamMetadata;
    } catch {
      return null;
    }
  }
}

export function createFileScriptStreamSink(directory: string): AITunnelStreamSink {
  return new FileScriptStreamSink(directory);
}
