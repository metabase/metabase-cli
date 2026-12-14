import type { DataAppFactory } from "@metabase/embedding-sdk-react/data-app";

import "./index.css";

import App from "./App";
import { sdkTheme } from "./kit/theme";
import { AppError } from "./kit/ui";

// The data app's entry point. Return the root component plus any `providerProps`
// the host should apply to `MetabaseProvider` (e.g. `theme`,
// `allowedCustomVisualizations`).
const factory: DataAppFactory = () => ({
  component: App,
  providerProps: { theme: sdkTheme, errorComponent: AppError },
});

export default factory;
