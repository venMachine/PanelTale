import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lastLoginUrl } from "./browser-mail.mjs";

let outbox;

beforeEach(async () => {
  outbox = await mkdtemp(path.join(tmpdir(), "paneltale-mail-test-"));
  vi.stubEnv("PANELTALE_MAIL_OUTBOX_DIR", outbox);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(outbox, { recursive: true, force: true });
});

describe("browser mail outbox", () => {
  it("returns only the requested recipient's link created after the attempt", async () => {
    await writeFile(path.join(outbox, "login-1.json"), JSON.stringify({
      to: "other@example.com", createdAt: "2026-12-24T12:00:01.000Z", url: "http://localhost:3000/auth/verify?token=other",
    }));
    await writeFile(path.join(outbox, "login-2.json"), JSON.stringify({
      to: "reader@example.com", createdAt: "2026-12-24T11:59:59.000Z", url: "http://localhost:3000/auth/verify?token=old",
    }));
    await writeFile(path.join(outbox, "login-3.json"), JSON.stringify({
      to: "reader@example.com", createdAt: "2026-12-24T12:00:01.000Z", url: "http://localhost:3000/auth/verify?token=fresh",
    }));

    await expect(lastLoginUrl("reader@example.com", Date.parse("2026-12-24T12:00:00.000Z"), 50))
      .resolves.toBe("http://localhost:3000/auth/verify?token=fresh");
  });

  it("waits for a delayed email and tolerates a partially written JSON file", async () => {
    await writeFile(path.join(outbox, "login-partial.json"), "{");
    const pending = lastLoginUrl("reader@example.com", 0, 2000);
    await new Promise((resolve) => setTimeout(resolve, 350));
    await writeFile(path.join(outbox, "login-ready.json"), JSON.stringify({
      to: "reader@example.com", createdAt: new Date().toISOString(), url: "http://localhost:3000/auth/verify?token=ready",
    }));
    await expect(pending).resolves.toContain("token=ready");
    expect(JSON.parse(await readFile(path.join(outbox, "login-ready.json"), "utf8")).to).toBe("reader@example.com");
  });

  it("creates no outbox directory and reports a bounded failure", async () => {
    await rm(outbox, { recursive: true, force: true });
    await expect(lastLoginUrl("missing@example.com", 0, 30)).rejects.toThrow(/no login email/);
    await mkdir(outbox, { recursive: true });
  });
});
