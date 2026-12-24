import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveDevDbConfig } from "../scripts/dev-db-config";

describe("dev PostgreSQL config", () => {
  it("uses DATABASE_URL port and an explicitly isolated data directory", () => {
    const config = resolveDevDbConfig({
      DATABASE_URL: "postgresql://paneltale:***@localhost:54330/paneltale",
      PANELTALE_DB_DIR: ".data/pg-agent",
    });

    expect(config.port).toBe(54330);
    expect(config.dataDir).toBe(path.resolve(".data/pg-agent"));
  });

  it("keeps the original defaults without environment overrides", () => {
    const config = resolveDevDbConfig({});

    expect(config.port).toBe(54329);
    expect(config.dataDir).toBe(path.resolve(".data/pg"));
  });
});
