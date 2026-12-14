import { renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { dataAppConfig } from "@metabase/embedding-sdk-react/data-app-dev/config";
import tailwindcss from "@tailwindcss/vite";
import { loadEnv, mergeConfig } from "vite";
import type { Plugin } from "vite";

// The preview moves past 5174 when another app's preview holds it, so it records the URL it bound
// to for `npm run check:render`. Vite loads this file alone, so it names the file itself.
const DEV_URL_FILE = ".dev-url";

function devUrlFile(): Plugin {
  return {
    name: "dev-url-file",
    configureServer(server) {
      const { httpServer } = server;
      if (httpServer === null) {
        return;
      }
      const { root } = server.config;
      const path = join(root, DEV_URL_FILE);
      httpServer.on("listening", () => {
        const url = server.resolvedUrls?.local[0];
        if (url === undefined) {
          return;
        }
        // Through a rename, so a reader never sees half a URL.
        const temp = `${path}.${process.pid}.tmp`;
        writeFileSync(temp, `${url}\n`);
        renameSync(temp, path);
      });
      httpServer.on("close", () => rmSync(path, { force: true }));
    },
  };
}

// src/kit/palette.ts declares Lato from Metabase's own files under `app/fonts/`, relative to the
// page. In Metabase that is the instance; here it is the preview, which relays it to the instance
// `.env.local` names.
const INSTANCE_FONTS_PATH = "/app/fonts";
const INSTANCE_URL_KEY = "DATA_APP_MB_URL";

function instanceFonts(): Plugin {
  return {
    name: "instance-fonts",
    // Runs after dataAppConfig's own plugin, which sets `envDir` to the directory of `.env.local`.
    config({ envDir }, { mode }) {
      if (envDir === undefined) {
        throw new Error("dataAppConfig() set no envDir, so the preview can't find the instance.");
      }
      const instance = loadEnv(mode, envDir, INSTANCE_URL_KEY)[INSTANCE_URL_KEY];
      if (instance === undefined) {
        return null;
      }
      return {
        server: { proxy: { [INSTANCE_FONTS_PATH]: { target: instance, changeOrigin: true } } },
      };
    },
  };
}

export default mergeConfig(dataAppConfig(), {
  plugins: [tailwindcss(), devUrlFile(), instanceFonts()],
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
});
