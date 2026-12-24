export interface StructuredLogInput {
  level: "info" | "warn" | "error";
  event: string;
  operation: string;
  orderId?: string;
  jobId?: string;
  attempt?: number;
  revision?: number;
  modelId?: string;
  pageNumber?: number;
  costRub?: number | null;
  durationMs?: number;
  error?: unknown;
  [key: string]: unknown;
}

export type StructuredLogger = (entry: StructuredLogInput) => void;

interface WriteLogOptions {
  now?: () => Date;
  sink?: (line: string) => void;
}

function errorName(error: unknown): string {
  const name = error instanceof Error ? error.name : "NonError";
  return /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(name) ? name : "Error";
}

export function writeStructuredLog(entry: StructuredLogInput, options: WriteLogOptions = {}) {
  const output = {
    timestamp: (options.now ?? (() => new Date()))().toISOString(),
    level: entry.level,
    event: entry.event,
    ...(entry.orderId !== undefined ? { orderId: entry.orderId } : {}),
    ...(entry.jobId !== undefined ? { jobId: entry.jobId } : {}),
    operation: entry.operation,
    ...(entry.attempt !== undefined ? { attempt: entry.attempt } : {}),
    ...(entry.revision !== undefined ? { revision: entry.revision } : {}),
    ...(entry.modelId !== undefined ? { modelId: entry.modelId } : {}),
    ...(entry.pageNumber !== undefined ? { pageNumber: entry.pageNumber } : {}),
    ...(entry.costRub !== undefined ? { costRub: entry.costRub } : {}),
    ...(entry.durationMs !== undefined ? { durationMs: entry.durationMs } : {}),
    ...(entry.error !== undefined ? { error: { name: errorName(entry.error) } } : {}),
  };
  const sink = options.sink ?? ((line: string) => {
    if (process.env.NODE_ENV !== "test") console.log(line);
  });
  sink(JSON.stringify(output));
}
