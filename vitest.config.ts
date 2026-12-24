import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Prisma migrations do not own pg-boss tables. Initialize them once for a
    // clean checkout without starting workers or processing paid generations.
    globalSetup: "./tests/global-setup.ts",
    testTimeout: 20_000,
    hookTimeout: 20_000,
    env: {
      // Developer shell may enable paid providers; tests must stay deterministic and offline.
      GENERATION_PROVIDER: "test",
    },
  },
});
