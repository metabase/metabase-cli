import type { DataAppFactory } from "@metabase/embedding-sdk-react/data-app";

import "./index.css";

import App from "./App";
import { sdkTheme } from "./kit/theme";
import { AppError, AppRoot } from "./kit/ui";

// The entry mounts the root, so a page that rewrites App.tsx keeps the look.
function Root() {
  return (
    <AppRoot>
      <App />
    </AppRoot>
  );
}

// The data app's entry point. Return the root component plus any `providerProps`
// the host should apply to `MetabaseProvider` (e.g. `theme`,
// `allowedCustomVisualizations`).
const factory: DataAppFactory = () => ({
  component: Root,
  providerProps: { theme: sdkTheme, errorComponent: AppError },
});

export default factory;
