import { defineConfig } from "vitest/config";

// Settings for `npm run test:live`, which contacts the real data sources.
export default defineConfig({
  test: {
    include: ["tests/**/*.live.ts"],
    testTimeout: 60_000,
    // Show the real values, so a person can check that they look sensible.
    reporters: ["verbose"],
    disableConsoleIntercept: true,
  },
});
