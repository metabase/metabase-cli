import type { DataAppFactory } from "@metabase/embedding-sdk-react/data-app";

import "./index.css";

import App from "./App";
import { sdkTheme } from "./kit/theme";
import { AppError, AppRoot } from "./kit/ui";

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
