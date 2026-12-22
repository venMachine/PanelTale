export type WorkerErrorEvent = "worker.unhandled_rejection" | "worker.uncaught_exception";

export interface WorkerErrorLogEntry {
  event: string;
  error: { name: string; message: string };
}

interface ErrorEventTarget {
  on(event: string, listener: (reason: unknown) => void): unknown;
  off(event: string, listener: (reason: unknown) => void): unknown;
}

export function sanitizeWorkerErrorMessage(value: string): string {
  return value
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, "$1[redacted]@")
    .replace(/\b(Bearer)\s+[^\s,;]+/gi, "$1 [redacted]")
    .replace(/\b((?:access|refresh|id)[_-]?token|client[_-]?secret|api[_-]?key|token|password|secret|authorization)(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi, "$1$2[redacted]")
    .replace(/\bsk-[a-z0-9_-]+/gi, "[redacted]")
    .slice(0, 500);
}

function errorDetails(reason: unknown): WorkerErrorLogEntry["error"] {
  if (reason instanceof Error) {
    return {
      name: sanitizeWorkerErrorMessage(reason.name || "Error"),
      message: sanitizeWorkerErrorMessage(reason.message),
    };
  }
  return {
    name: "NonError",
    message: typeof reason === "string" ? sanitizeWorkerErrorMessage(reason) : "Non-Error thrown",
  };
}

export function installWorkerErrorHandlers(options: {
  target?: ErrorEventTarget;
  logger: (entry: WorkerErrorLogEntry) => void;
  onFatal: (event: WorkerErrorEvent) => Promise<void> | void;
}): () => void {
  const target = options.target ?? process;
  const report = (event: WorkerErrorEvent, reason: unknown) => {
    options.logger({ event, error: errorDetails(reason) });
    try {
      Promise.resolve(options.onFatal(event)).catch((error: unknown) => {
        options.logger({ event: "worker.fatal_handler_error", error: errorDetails(error) });
      });
    } catch (error) {
      options.logger({ event: "worker.fatal_handler_error", error: errorDetails(error) });
    }
  };
  const onUnhandledRejection = (reason: unknown) => report("worker.unhandled_rejection", reason);
  const onUncaughtException = (reason: unknown) => report("worker.uncaught_exception", reason);

  target.on("unhandledRejection", onUnhandledRejection);
  target.on("uncaughtException", onUncaughtException);
  return () => {
    target.off("unhandledRejection", onUnhandledRejection);
    target.off("uncaughtException", onUncaughtException);
  };
}
