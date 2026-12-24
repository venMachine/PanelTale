import { describe, expect, it, vi } from "vitest";
import { writeStructuredLog } from "../src/lib/structured-log";

describe("structured logs", () => {
  it("writes one JSON line with job fields and without PII or error messages", () => {
    const sink = vi.fn();

    writeStructuredLog({
      level: "error",
      event: "job.failed",
      orderId: "order-1",
      jobId: "job-1",
      operation: "book.story",
      attempt: 2,
      costRub: 3.25,
      error: new Error("Masha, private wish, api_key=secret"),
      wishes: "private wish",
      email: "private@example.com",
    }, {
      now: () => new Date("2026-12-23T18:30:00.000Z"),
      sink,
    });

    expect(sink).toHaveBeenCalledTimes(1);
    const line = sink.mock.calls[0]![0] as string;
    expect(JSON.parse(line)).toEqual({
      timestamp: "2026-12-23T18:30:00.000Z",
      level: "error",
      event: "job.failed",
      orderId: "order-1",
      jobId: "job-1",
      operation: "book.story",
      attempt: 2,
      costRub: 3.25,
      error: { name: "Error" },
    });
    expect(line).not.toContain("Masha");
    expect(line).not.toContain("private wish");
    expect(line).not.toContain("private@example.com");
    expect(line).not.toContain("secret");
  });
});
