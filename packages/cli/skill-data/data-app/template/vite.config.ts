import { resolve } from "node:path";

import { dataAppConfig } from "@metabase/embedding-sdk-react/data-app-dev/config";
import { mergeConfig } from "vite";

export default mergeConfig(dataAppConfig(), {
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
});
