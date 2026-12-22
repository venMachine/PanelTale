import { beforeEach, describe, expect, it } from "vitest";
import {
  fullComicExpireInSeconds,
  queueDefinitions,
  QUEUE_EXPIRY_DEFAULTS,
  QUEUES,
  type QueueExpiryConfig,
} from "../src/lib/queue";

const config: QueueExpiryConfig = {
  storySeconds: 111,
  coverSeconds: 222,
  fullBaseSeconds: 333,
  fullPerPageSeconds: 444,
};

describe("T-08 queue expiration", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://fake:fake@localhost:54330/paneltale";
  });

  it("uses independent story/cover/full queue expirations", () => {
    const definitions = queueDefinitions(config);

    expect(definitions).toEqual([
      expect.objectContaining({ name: QUEUES.story, expireInSeconds: 111 }),
      expect.objectContaining({ name: QUEUES.cover, expireInSeconds: 222 }),
      expect.objectContaining({ name: QUEUES.fullBook, expireInSeconds: 86_399 }),
    ]);
    expect(definitions.map((queue) => queue.retryLimit)).toEqual([3, 3, 3]);
  });

  it("computes full expiration from the actual page count", () => {
    expect(fullComicExpireInSeconds(2, config)).toBe(333 + 2 * 444);
    expect(fullComicExpireInSeconds(20, config)).toBe(333 + 20 * 444);
  });

  it("has defaults above the measured provider/VLM worst-case per page", () => {
    // Two VLM rounds can each take 3 * 8 minute image attempts plus
    // 2 * 1 minute VLM attempts: 52 minutes before storage/PDF overhead.
    expect(QUEUE_EXPIRY_DEFAULTS.fullPerPageSeconds).toBeGreaterThanOrEqual(60 * 60);
    expect(fullComicExpireInSeconds(20)).toBe(21 * 60 * 60);
    expect(QUEUE_EXPIRY_DEFAULTS.storySeconds).toBeGreaterThan(31 * 60);
    expect(QUEUE_EXPIRY_DEFAULTS.coverSeconds).toBeGreaterThan(85 * 60);
  });

  it("caps at pg-boss v10's strict less-than-24-hour limit", () => {
    expect(fullComicExpireInSeconds(300)).toBe(86_399);
  });

  it("rejects invalid page counts instead of creating a short expiration", () => {
    expect(() => fullComicExpireInSeconds(0, config)).toThrow(/pageCount/);
    expect(() => fullComicExpireInSeconds(1.5, config)).toThrow(/pageCount/);
  });
});
