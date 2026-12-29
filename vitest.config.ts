import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Deterministic starting point for every test file: lib/db.ts defaults
    // to the dev database file, and DB-backed suites point it at their own
    // throwaway file via tests/helpers/test-db.ts before importing it.
    env: { DATABASE_URL: "file:./dev.db" },
  },
});
