import { NextResponse } from "next/server";

interface ReadinessDependencies {
  checkDatabase: () => Promise<void>;
  checkStorage: () => Promise<void>;
  timeoutMs?: number;
  cacheTtlMs?: number;
}

type CheckResult = "ok" | "error";
interface ReadinessResult {
  database: CheckResult;
  storage: CheckResult;
}

function readinessResponse(result: ReadinessResult) {
  const ready = result.database === "ok" && result.storage === "ok";
  return NextResponse.json(
    { status: ready ? "ready" : "not_ready", checks: result },
    { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}

export function createReadinessHandler(deps: ReadinessDependencies) {
  const timeoutMs = deps.timeoutMs ?? 3_000;
  const cacheTtlMs = deps.cacheTtlMs ?? 5_000;
  let cached: { result: ReadinessResult; expiresAt: number } | null = null;
  let inFlight: Promise<ReadinessResult> | null = null;

  const check = async (probe: () => Promise<void>): Promise<CheckResult> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        probe(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Readiness check timed out")), timeoutMs);
        }),
      ]);
      return "ok";
    } catch {
      return "error";
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };

  const runChecks = async (): Promise<ReadinessResult> => {
    const [database, storage] = await Promise.all([
      check(deps.checkDatabase),
      check(deps.checkStorage),
    ]);
    return { database, storage };
  };

  return async function GET() {
    if (cached !== null && Date.now() < cached.expiresAt) {
      return readinessResponse(cached.result);
    }

    inFlight ??= runChecks().then(
      (result) => {
        cached = { result, expiresAt: Date.now() + cacheTtlMs };
        inFlight = null;
        return result;
      },
      (error: unknown) => {
        inFlight = null;
        throw error;
      },
    );

    return readinessResponse(await inFlight);
  };
}
