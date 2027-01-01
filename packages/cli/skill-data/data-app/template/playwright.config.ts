import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

// `npm run dev` moves past 5174 when another app's preview holds it, and records the URL it bound
// to here (vite.config.ts).
const DEV_URL_FILE = join(import.meta.dirname, ".dev-url");
const DEV_URL = existsSync(DEV_URL_FILE) ? readFileSync(DEV_URL_FILE, "utf8").trim() : null;
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? DEV_URL ?? "http://localhost:5174/";
const PORT = Number(new URL(BASE_URL).port);
const GRACEFUL_SHUTDOWN_MS = 5_000;

export default defineConfig({
  testDir: "e2e",
  use: { ...devices["Desktop Chrome"], baseURL: BASE_URL },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    port: PORT,
    // Only the preview `.dev-url` names: with none, whatever else holds the port is not this app.
    reuseExistingServer: DEV_URL !== null,
    // So the preview removes its `.dev-url`, which a SIGKILL would leave behind.
    gracefulShutdown: { signal: "SIGTERM", timeout: GRACEFUL_SHUTDOWN_MS },
  },
});
