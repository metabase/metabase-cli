import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { dataAppConfig } from "@metabase/embedding-sdk-react/data-app-dev/config";
import { loadEnv, mergeConfig } from "vite";
import type { Plugin } from "vite";

import { INSTANCE_FONTS_PATH, dropCredentials } from "./scripts/font-relay";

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
        server: {
          proxy: {
            [INSTANCE_FONTS_PATH]: {
              target: instance,
              changeOrigin: true,
              configure: (proxy) => {
                proxy.on("proxyReq", dropCredentials);
              },
            },
          },
        },
      };
    },
  };
}

// The preview moves past 5174 when another app's preview holds it, so it records the URL it bound
// to for `npm run check:render` and `npm run test:e2e`.
const DEV_URL_FILE = ".dev-url";

// A signal ends the preview with no `exit` event: the file goes then too, so no check opens
// whatever takes the port next. Ctrl-C sends SIGINT, `npm run test:e2e` SIGTERM, a closed terminal
// SIGHUP.
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

function devUrlFile(): Plugin {
  return {
    name: "dev-url-file",
    configureServer(server) {
      const httpServer = server.httpServer;
      if (httpServer === null) {
        return;
      }
      const path = join(server.config.root, DEV_URL_FILE);
      // Only a preview that bound its port owns the file: one refused the port leaves the running
      // preview's file alone.
      httpServer.once("listening", () => {
        const url = server.resolvedUrls?.local[0];
        if (url === undefined) {
          return;
        }
        writeFileSync(path, `${url}\n`);
        const remove = () => rmSync(path, { force: true });
        const stops = STOP_SIGNALS.map((signal) => {
          const stop = () => {
            remove();
            process.kill(process.pid, signal);
          };
          process.once(signal, stop);
          return { signal, stop };
        });
        process.once("exit", remove);
        // A restart closes this server and starts one that writes the file again.
        httpServer.once("close", () => {
          remove();
          process.off("exit", remove);
          for (const { signal, stop } of stops) {
            process.off(signal, stop);
          }
        });
      });
    },
  };
}

export default mergeConfig(dataAppConfig(), {
  plugins: [instanceFonts(), devUrlFile()],
});
