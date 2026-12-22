import {
  interruptFlow2FullGeneration,
  type FullGenerationClaim,
} from "./flow2/full-job";

export interface WorkerBoss {
  stop(options: { graceful: boolean; timeout: number; wait: boolean }): Promise<void>;
}

export interface WorkerController {
  stop(): Promise<void> | void;
}

export class ActiveFullGenerationClaims {
  private readonly claims = new Map<string, FullGenerationClaim>();
  private interruptLateClaim: ((claim: FullGenerationClaim) => Promise<void>) | null = null;

  claim(jobId: string, claim: FullGenerationClaim): void | Promise<void> {
    this.claims.set(jobId, claim);
    return this.interruptLateClaim?.(claim);
  }

  release(jobId: string): void {
    this.claims.delete(jobId);
  }

  snapshot(): FullGenerationClaim[] {
    return [...this.claims.values()];
  }

  startCleanup(interrupt: (claim: FullGenerationClaim) => Promise<void>): void {
    this.interruptLateClaim = interrupt;
  }
}

export interface WorkerLifecycleOptions {
  boss: WorkerBoss;
  controllers: WorkerController[];
  activeFullClaims: ActiveFullGenerationClaims;
  shutdownTimeoutMs: number;
  interruptFull?: typeof interruptFlow2FullGeneration;
}

export function createWorkerLifecycle(options: WorkerLifecycleOptions) {
  const interruptFull = options.interruptFull ?? interruptFlow2FullGeneration;
  let stopPromise: Promise<{ timedOut: boolean; interrupted: number }> | null = null;

  return {
    stop() {
      if (!stopPromise) {
        stopPromise = (async () => {
          const errors: unknown[] = [];
          for (const controller of options.controllers) {
            try {
              await controller.stop();
            } catch (error) {
              errors.push(error);
            }
          }
          // pg-boss v10 stops fetching, polls active handlers every 500 ms up to
          // timeout, then fails remaining work-in-progress before resolving.
          try {
            await options.boss.stop({
              graceful: true,
              timeout: options.shutdownTimeoutMs,
              wait: true,
            });
          } catch (error) {
            errors.push(error);
          }
          const interruptions = new Map<FullGenerationClaim, Promise<void>>();
          let interrupted = 0;
          const interruptClaim = (claim: FullGenerationClaim): Promise<void> => {
            const existing = interruptions.get(claim);
            if (existing) return existing;
            const pending = (async () => {
              if (await interruptFull(claim, "worker_shutdown_timeout")) interrupted += 1;
            })();
            interruptions.set(claim, pending);
            void pending.catch((error: unknown) => { errors.push(error); });
            return pending;
          };
          options.activeFullClaims.startCleanup(interruptClaim);
          const remaining = options.activeFullClaims.snapshot();
          for (const claim of remaining) interruptClaim(claim);

          // Late claims start their owner-safe interruption in claim(). Keep
          // draining the promise set until registrations made while awaiting
          // earlier interruptions have also settled.
          let awaited = 0;
          while (awaited < interruptions.size) {
            const pending = [...interruptions.values()].slice(awaited);
            awaited += pending.length;
            await Promise.all(pending.map((interruption) => interruption.catch(() => {})));
          }

          if (errors.length > 0) throw new AggregateError(errors, "Worker shutdown failed");
          return { timedOut: interruptions.size > 0, interrupted };
        })();
      }
      return stopPromise;
    },
  };
}
