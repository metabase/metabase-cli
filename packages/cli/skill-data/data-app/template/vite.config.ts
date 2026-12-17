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

function devUrlFile(): Plugin {
  return {
    name: "dev-url-file",
    configureServer(server) {
      const path = join(server.config.root, DEV_URL_FILE);
      server.httpServer?.on("listening", () => {
        const url = server.resolvedUrls?.local[0];
        if (url !== undefined) {
          writeFileSync(path, `${url}\n`);
        }
      });
      // Ctrl-C ends the preview with no `exit` event: the file goes then too, so no check opens
      // whatever takes the port next.
      const remove = () => rmSync(path, { force: true });
      process.once("exit", remove);
      process.once("SIGINT", () => {
        remove();
        process.kill(process.pid, "SIGINT");
      });
    },
  };
}

export default mergeConfig(dataAppConfig(), {
  plugins: [instanceFonts(), devUrlFile()],
});
