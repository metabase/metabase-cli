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

export default mergeConfig(dataAppConfig(), { plugins: [instanceFonts()] });
