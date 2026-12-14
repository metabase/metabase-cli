import { renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { dataAppConfig } from "@metabase/embedding-sdk-react/data-app-dev/config";
import { mergeConfig } from "vite";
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

export default mergeConfig(dataAppConfig(), { plugins: [devUrlFile()] });
