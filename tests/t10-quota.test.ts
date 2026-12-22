import { afterAll, describe, expect, it } from "vitest";
import { db } from "../src/lib/db";
import { ipSubject, readQuotaLimit } from "../src/lib/quota";
import { extractClientIp } from "../src/lib/client-ip";

const subjects = ["ip:198.51.100.221", "user:t10-quota-release"];

afterAll(async () => {
  await db.storyQuota.deleteMany({ where: { subject: { in: subjects } } });
  await db.$disconnect();
});

describe("T-10 canonical quota limits", () => {
  it.each([
    [undefined, 7],
    ["", 7],
    [" ", 7],
    ["\t\n", 7],
    ["1.5", 7],
    ["2.0", 7],
    ["0x10", 7],
    ["1e2", 7],
    ["-1", 7],
    ["-0", 7],
    ["+2", 7],
    ["01", 7],
    ["00", 7],
    ["NaN", 7],
    ["Infinity", 7],
    ["-Infinity", 7],
    ["9007199254740992", 7],
    ["9007199254740993", 7],
    ["0", 0],
    ["2", 2],
    ["9007199254740991", Number.MAX_SAFE_INTEGER],
  ])("readQuotaLimit(%j) returns %i", (value, expected) => {
    expect(readQuotaLimit(value, 7)).toBe(expected);
  });

  it("shares one fail-closed bucket for missing and invalid trusted IPs", () => {
    const source = { TRUSTED_CLIENT_IP_HEADER: "x-nginx-client-ip" };
    const missing = new Request("http://test.local");
    const invalid = new Request("http://test.local", {
      headers: { "x-nginx-client-ip": "not-an-ip" },
    });
    const forwardedOnly = new Request("http://test.local", {
      headers: { "x-forwarded-for": "198.51.100.10" },
    });

    expect(ipSubject(extractClientIp(missing, source))).toBe("ip:unknown");
    expect(ipSubject(extractClientIp(invalid, source))).toBe("ip:unknown");
    expect(ipSubject(extractClientIp(forwardedOnly, source))).toBe("ip:unknown");
  });
});

describe("T-10 exact rolling quota reservations", () => {
  it("returns reservation handles and releases only those rows", async () => {
    const existing = await db.storyQuota.create({ data: { subject: subjects[0]! } });
    const quota = await import("../src/lib/quota");
    const reservations = await db.$transaction((tx) => quota.consumeRollingQuota(
      tx,
      "StoryQuota",
      subjects.map((subject) => ({ subject, limit: 10 })),
    ));

    expect(reservations).toHaveLength(2);
    expect(reservations.map((reservation) => reservation.subject)).toEqual([...subjects].sort());
    expect(reservations.every((reservation) => typeof reservation.id === "string" && reservation.id.length > 0)).toBe(true);
    expect(reservations.some((reservation) => reservation.id === existing.id)).toBe(false);

    await db.$transaction((tx) => quota.releaseRollingQuota(tx, "StoryQuota", reservations));
    expect(await db.storyQuota.count({ where: { subject: subjects[0]! } })).toBe(1);
    expect(await db.storyQuota.count({ where: { subject: subjects[1]! } })).toBe(0);
    expect((await db.storyQuota.findMany({ where: { subject: { in: subjects } } })).map((row) => row.id)).toEqual([existing.id]);
  });
});
