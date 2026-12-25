import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The same `@` alias as apps/web/vite.config.ts and apps/web/tsconfig.json,
  // so web tests load components with their real `@/…` imports.
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./apps/web/src", import.meta.url)),
    },
  },
  test: {
    include: ["apps/*/src/**/*.test.{ts,tsx}", "packages/*/src/**/*.test.ts"],
    // Migrates one PGlite database per run for server tests to copy.
    globalSetup: ["apps/server/src/db/test-template.ts"],
    // Several server test files open their own PGlite in parallel, which can
    // pass the 5 s / 10 s defaults on a busy machine.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
