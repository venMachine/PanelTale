import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    testTimeout: 20_000,
    hookTimeout: 20_000,
    env: {
      // Developer shell may enable paid providers; tests must stay deterministic and offline.
      GENERATION_PROVIDER: "test",
    },
  },
});
