import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

// `npm run dev` moves past 5174 when another app's preview holds it, and records the URL it bound
// to here, so the specs run against this app's preview, as `npm run check:render` does.
const DEV_URL_FILE = join(import.meta.dirname, ".dev-url");
const DEFAULT_URL = "http://localhost:5174/";

function previewUrl(): string {
  const fromEnv = process.env.PLAYWRIGHT_BASE_URL;
  if (fromEnv !== undefined) {
    return fromEnv;
  }
  return existsSync(DEV_URL_FILE) ? readFileSync(DEV_URL_FILE, "utf8").trim() : DEFAULT_URL;
}

const BASE_URL = previewUrl();
const PORT = Number(new URL(BASE_URL).port);

export default defineConfig({
  testDir: "e2e",
  use: { ...devices["Desktop Chrome"], baseURL: BASE_URL },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: true,
  },
});
