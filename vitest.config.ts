import { defineConfig } from "vitest/config";

// Tests for `npm test`. They use made-up replies and never contact real services.
export default defineConfig({ test: { include: ["tests/**/*.test.ts"], setupFiles: ["tests/setup.ts"] } });
