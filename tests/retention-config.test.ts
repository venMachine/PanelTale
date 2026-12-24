import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/lib/env";

describe("retention configuration", () => {
  it("defaults to 30-day drafts/photos/story files, 90-day READY sheets and hourly cleanup", () => {
    const config = parseEnv({ NODE_ENV: "test", DATABASE_URL: "postgresql://localhost/paneltale" });

    expect(config).toMatchObject({
      RETENTION_INTERVAL_MS: 3_600_000,
      RETENTION_DRAFT_DAYS: 30,
      RETENTION_FAILED_PHOTOS_DAYS: 30,
      RETENTION_READY_SHEETS_DAYS: 90,
      RETENTION_STORY_FILES_DAYS: 30,
    });
  });
});
