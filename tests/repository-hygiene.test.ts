import { readdirSync, readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

function sourceFilesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFilesUnder(file);
    return /\.(?:ts|mts|cts|mjs|js)$/.test(entry.name) ? [file] : [];
  });
}

const sourceFiles = ["tests", "scripts"]
  .flatMap(sourceFilesUnder)
  .map((file) => file.replaceAll(path.sep, "/"))
  .filter((file) => file !== "tests/repository-hygiene.test.ts");

describe("repository test hygiene", () => {
  const testFiles = sourceFiles.filter((file) => file.startsWith("tests/") && file.endsWith(".test.ts"));

  it("does not depend on machine-specific absolute paths", () => {
    const offenders = testFiles.filter((file) => {
      const source = readFileSync(file, "utf8");
      return /(?:^|[^a-zA-Z])[a-zA-Z]:[\\/]/.test(source) || source.includes("/home/hermes/");
    });
    expect(offenders).toEqual([]);
  });

  it("does not delete shared quota buckets or entire tables during cleanup", () => {
    const offenders = testFiles.filter((file) => {
      if (!file.startsWith("tests/")) return false;
      const source = readFileSync(file, "utf8");
      return /deleteMany\(\s*\)/.test(source)
        || /startsWith:\s*["']ip:["']/.test(source)
        || source.includes("DELETE FROM \"GuestDraftQuota\" WHERE subject = 'ip:unknown'");
    });
    expect(offenders).toEqual([]);
  });

  it("documents the canonical local web, API and PostgreSQL endpoints", () => {
    const readme = readFileSync("README.md", "utf8");
    expect(readme).toContain("npm run dev -- -p 3101");
    expect(readme).toContain("NUXT_PUBLIC_API_BASE=http://localhost:3101");
    expect(readme).toContain("http://localhost:3000");
    expect(readme).toContain("54329");
  });

  it("uses the same canonical web URL in the example environment", () => {
    const env = readFileSync(".env.example", "utf8");
    expect(env).toContain("APP_URL=http://localhost:3000");
    expect(env).toContain("WEB_URL=http://localhost:3000");
  });

  it("does not commit generated normalization output", () => {
    expect(existsSync("tests/.tmp/raw-script-normalize-test.json")).toBe(false);
  });

  it("keeps browser checks portable across local and isolated environments", async () => {
    const helperPath = "tests/browser-config.mjs";
    const browserFiles = sourceFiles.filter((file) => /^tests\/browser-.*\.mjs$/.test(file)
      && file !== helperPath
      && readFileSync(file, "utf8").includes('require("playwright-core")'));
    expect(browserFiles.length).toBeGreaterThan(0);
    expect(existsSync(helperPath)).toBe(true);
    if (!existsSync(helperPath)) return;

    for (const file of browserFiles) {
      const source = readFileSync(file, "utf8");
      expect(source, file).toContain('from "./browser-config.mjs"');
      expect(source, file).not.toMatch(/localhost:\d+|chromium_headless_shell-|USERPROFILE/);
    }

    const { toWebUrl } = await import("./browser-config.mjs");
    expect(toWebUrl("http://localhost:3000/auth/verify?token=test", "http://localhost:3200")).toBe(
      "http://localhost:3200/auth/verify?token=test",
    );
  });

  it("requires an explicit test-generation opt-in before browser generation", async () => {
    const { assertTestGenerationEnabled } = await import("./browser-config.mjs");
    vi.stubEnv("PANELTALE_TEST_GENERATION", "");
    expect(() => assertTestGenerationEnabled()).toThrow(/PANELTALE_TEST_GENERATION=1/);
    vi.stubEnv("PANELTALE_TEST_GENERATION", "1");
    expect(() => assertTestGenerationEnabled()).not.toThrow();

    const generationFiles = [
      "tests/browser-check.mjs",
      "tests/browser-preview-check.mjs",
      "tests/browser-edit-check.mjs",
      "tests/browser-binding-check.mjs",
      "tests/browser-wizard-design-check.mjs",
      "tests/browser-flow2-full-e2e.mjs",
      "tests/browser-flow2-check.mjs",
    ];
    for (const file of generationFiles) {
      const source = readFileSync(file, "utf8");
      expect(source, file).toContain("assertTestGenerationEnabled");
      expect(source, file).toMatch(/assertTestGenerationEnabled\(\)/);
    }
  });

  it("does not use retired preview and reader selectors", () => {
    const offenders = [
      "tests/browser-binding-check.mjs",
      "tests/browser-preview-check.mjs",
      "scripts/verify-reader-redesign.mjs",
    ].filter((file) => /\.order__(?:preview|photos)|\.book-stage__status|\.pt-reader__arrow--(?:prev|next)/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("keeps the offline reader check independent of a Windows Chromium installation", () => {
    const source = readFileSync("scripts/verify-reader-redesign.mjs", "utf8");
    expect(source).not.toMatch(/USERPROFILE|chromium_headless_shell-|C:\/Program Files/);
    expect(source).toContain("chromium.executablePath()");
  });

  it("runs the browser smoke suite with isolated database and test providers", () => {
    const workflow = readFileSync(".github/workflows/test.yml", "utf8");
    expect(workflow).toContain("DATABASE_URL: postgresql://paneltale:paneltale@127.0.0.1:5432/paneltale");
    expect(workflow).toContain("GENERATION_PROVIDER: test");
    expect(workflow).toContain("npx prisma migrate deploy");
    expect(workflow).toContain("node tests/browser-check.mjs");
    expect(workflow).toContain("node tests/browser-preview-check.mjs");
    expect(workflow).toContain("node tests/browser-edit-check.mjs");
    expect(workflow).toContain("npm run worker");
    expect(workflow).toContain("npx playwright-core install --with-deps chromium");
    expect(workflow).not.toContain("postgresql://paneltale:***");
  });

  it("requires an explicit double opt-in before every paid manual script", async () => {
    const helperPath = "scripts/manual/live-guard.ts";
    expect(existsSync(helperPath)).toBe(true);
    const { requirePaidLiveRun } = await import("../scripts/manual/live-guard");

    vi.stubEnv("AITUNNEL_LIVE", "0");
    vi.stubEnv("GENERATION_PROVIDER", "aitunnel");
    vi.stubEnv("PANELTALE_LIVE_CONFIRM", "I_ACCEPT_PAID_AITUNNEL_CALLS");
    expect(() => requirePaidLiveRun()).toThrow(/AITUNNEL_LIVE=1/);

    vi.stubEnv("AITUNNEL_LIVE", "1");
    vi.stubEnv("PANELTALE_LIVE_CONFIRM", "");
    expect(() => requirePaidLiveRun()).toThrow(/PANELTALE_LIVE_CONFIRM/);

    vi.stubEnv("PANELTALE_LIVE_CONFIRM", "I_ACCEPT_PAID_AITUNNEL_CALLS");
    expect(() => requirePaidLiveRun()).not.toThrow();

    for (const file of ["scripts/manual/test-live-aurora.ts", "scripts/manual/check-fresh-vlm.ts"]) {
      expect(existsSync(file), file).toBe(true);
      expect(readFileSync(file, "utf8"), file).toContain("requirePaidLiveRun()");
    }
    expect(existsSync("scripts/test-live-aurora.ts")).toBe(false);
    expect(existsSync("scripts/check-fresh-vlm.ts")).toBe(false);
    expect(existsSync("scripts/run-aurora-through-api.ts")).toBe(false);
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});
