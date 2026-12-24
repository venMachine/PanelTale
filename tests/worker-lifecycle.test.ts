import { describe, expect, it, vi } from "vitest";
import {
  ActiveFullGenerationClaims,
  createWorkerLifecycle,
} from "../src/lib/worker-lifecycle";

const claim = { orderId: "order-1", revision: 2, ownerToken: "owner-1" };

describe("T-08 worker lifecycle", () => {
  it("stops timers before pg-boss and is idempotent", async () => {
    const calls: string[] = [];
    const boss = {
      stop: vi.fn(async () => { calls.push("boss"); }),
    };
    const controller = {
      stop: vi.fn(async () => { calls.push("timer"); }),
    };
    const lifecycle = createWorkerLifecycle({
      boss,
      controllers: [controller],
      activeFullClaims: new ActiveFullGenerationClaims(),
      shutdownTimeoutMs: 1234,
      interruptFull: vi.fn(),
    });

    const first = await lifecycle.stop();
    const second = await lifecycle.stop();

    expect(first).toEqual({ timedOut: false, interrupted: 0 });
    expect(second).toBe(first);
    expect(calls).toEqual(["timer", "boss"]);
    expect(boss.stop).toHaveBeenCalledTimes(1);
    expect(boss.stop).toHaveBeenCalledWith({ graceful: true, timeout: 1234, wait: true });
    expect(controller.stop).toHaveBeenCalledTimes(1);
  });

  it("does not interrupt a job that completes within the graceful timeout", async () => {
    const activeFullClaims = new ActiveFullGenerationClaims();
    activeFullClaims.claim("job-1", claim);
    const interruptFull = vi.fn();
    const boss = {
      stop: vi.fn(async () => { activeFullClaims.release("job-1"); }),
    };
    const lifecycle = createWorkerLifecycle({
      boss,
      controllers: [],
      activeFullClaims,
      shutdownTimeoutMs: 1000,
      interruptFull,
    });

    await expect(lifecycle.stop()).resolves.toEqual({ timedOut: false, interrupted: 0 });
    expect(interruptFull).not.toHaveBeenCalled();
  });

  it("interrupts only claims still active after the pg-boss timeout", async () => {
    const activeFullClaims = new ActiveFullGenerationClaims();
    activeFullClaims.claim("job-1", claim);
    const interruptFull = vi.fn().mockResolvedValue(true);
    const lifecycle = createWorkerLifecycle({
      boss: { stop: vi.fn().mockResolvedValue(undefined) },
      controllers: [],
      activeFullClaims,
      shutdownTimeoutMs: 1000,
      interruptFull,
    });

    await expect(lifecycle.stop()).resolves.toEqual({ timedOut: true, interrupted: 1 });
    expect(interruptFull).toHaveBeenCalledWith(claim, "worker_shutdown_timeout");
  });

  it("interrupts a late claim registered while an earlier interruption is blocked", async () => {
    const lateClaim = { orderId: "order-late", revision: 3, ownerToken: "owner-late" };
    const activeFullClaims = new ActiveFullGenerationClaims();
    activeFullClaims.claim("job-1", claim);
    let signalFirstInterruption!: () => void;
    let releaseFirstInterruption!: () => void;
    const firstInterruptionStarted = new Promise<void>((resolve) => { signalFirstInterruption = resolve; });
    const firstInterruptionGate = new Promise<void>((resolve) => { releaseFirstInterruption = resolve; });
    const interruptFull = vi.fn(async (current: typeof claim) => {
      if (current === claim) {
        signalFirstInterruption();
        await firstInterruptionGate;
      }
      return true;
    });
    const lifecycle = createWorkerLifecycle({
      boss: { stop: vi.fn().mockResolvedValue(undefined) },
      controllers: [],
      activeFullClaims,
      shutdownTimeoutMs: 1000,
      interruptFull,
    });

    const stopping = lifecycle.stop();
    await firstInterruptionStarted;
    const lateInterruption = activeFullClaims.claim("job-late", lateClaim);
    releaseFirstInterruption();

    await expect(stopping).resolves.toEqual({ timedOut: true, interrupted: 2 });
    await lateInterruption;
    expect(interruptFull).toHaveBeenCalledTimes(2);
    expect(interruptFull).toHaveBeenNthCalledWith(1, claim, "worker_shutdown_timeout");
    expect(interruptFull).toHaveBeenNthCalledWith(2, lateClaim, "worker_shutdown_timeout");
  });

  it("attempts every controller and pg-boss when one controller fails", async () => {
    const controllerError = new Error("payment reconciliation stop failed");
    const first = { stop: vi.fn().mockResolvedValue(undefined) };
    const failing = { stop: vi.fn().mockRejectedValue(controllerError) };
    const last = { stop: vi.fn().mockResolvedValue(undefined) };
    const boss = { stop: vi.fn().mockResolvedValue(undefined) };
    const lifecycle = createWorkerLifecycle({
      boss,
      controllers: [first, failing, last],
      activeFullClaims: new ActiveFullGenerationClaims(),
      shutdownTimeoutMs: 1000,
      interruptFull: vi.fn(),
    });

    const stopping = lifecycle.stop();
    await expect(stopping).rejects.toMatchObject({
      name: "AggregateError",
      errors: [controllerError],
    });
    await expect(lifecycle.stop()).rejects.toBe(await stopping.catch((error) => error));

    expect(first.stop).toHaveBeenCalledTimes(1);
    expect(failing.stop).toHaveBeenCalledTimes(1);
    expect(last.stop).toHaveBeenCalledTimes(1);
    expect(boss.stop).toHaveBeenCalledTimes(1);
  });

  it("attempts every timed-out claim and aggregates interruption failures", async () => {
    const secondClaim = { orderId: "order-2", revision: 4, ownerToken: "owner-2" };
    const interruptionError = new Error("first claim interruption failed");
    const activeFullClaims = new ActiveFullGenerationClaims();
    activeFullClaims.claim("job-1", claim);
    activeFullClaims.claim("job-2", secondClaim);
    const interruptFull = vi.fn(async (current: typeof claim) => {
      if (current === claim) throw interruptionError;
      return true;
    });
    const boss = { stop: vi.fn().mockResolvedValue(undefined) };
    const lifecycle = createWorkerLifecycle({
      boss,
      controllers: [],
      activeFullClaims,
      shutdownTimeoutMs: 1000,
      interruptFull,
    });

    const stopping = lifecycle.stop();
    await expect(stopping).rejects.toMatchObject({
      name: "AggregateError",
      errors: [interruptionError],
    });
    await expect(lifecycle.stop()).rejects.toBe(await stopping.catch((error) => error));

    expect(interruptFull).toHaveBeenCalledTimes(2);
    expect(interruptFull).toHaveBeenNthCalledWith(1, claim, "worker_shutdown_timeout");
    expect(interruptFull).toHaveBeenNthCalledWith(2, secondClaim, "worker_shutdown_timeout");
    expect(boss.stop).toHaveBeenCalledTimes(1);
  });
});
