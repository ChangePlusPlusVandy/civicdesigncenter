import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// Real browsers against the production build: the server serves the built
// client and the sandbox from one origin, as on the droplet.
const PORT = 4321;

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  workers: 1,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1366, height: 768 },
    trace: "retain-on-failure",
  },
  webServer: {
    // Its own PGlite folder, so it never shares one with a running dev server.
    command: "npm run build && npm run db:migrate -w apps/server && npm start",
    env: {
      NODE_ENV: "production",
      PORT: String(PORT),
      PGLITE_DIR: fileURLToPath(new URL("./.pglite-e2e-main", import.meta.url)),
      SANDBOX_PGLITE_DIR: "./.pglite-e2e",
      // Test values; they protect nothing.
      SESSION_SECRET: "e2e-session-secret-that-is-long-enough",
      TEACHER_INVITE_CODE: "e2e-invite",
      PUBLIC_URL: `http://localhost:${PORT}`,
    },
    url: `http://localhost:${PORT}/healthz`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
