import { fileURLToPath } from "node:url";

import { defineWorkspace } from "vitest/config";

const CLIENT_SRC = fileURLToPath(new URL("./packages/client/src", import.meta.url));
const DATA_APP_SRC = fileURLToPath(new URL("./packages/data-app/src", import.meta.url));

// The export maps of `@metabase/client` and `@metabase/data-app` name their built output, which is
// what a consumer installs. In this workspace every importer reads the source, matching the `paths`
// mapping in the root tsconfig.
const packageSources = {
  alias: [
    { find: /^@metabase\/client$/, replacement: `${CLIENT_SRC}/index.ts` },
    { find: /^@metabase\/client\//, replacement: `${CLIENT_SRC}/` },
    { find: /^@metabase\/data-app$/, replacement: `${DATA_APP_SRC}/index.ts` },
    { find: /^@metabase\/data-app\//, replacement: `${DATA_APP_SRC}/` },
  ],
};

export default defineWorkspace([
  {
    resolve: packageSources,
    test: {
      name: "unit",
      include: [
        "packages/cli/src/**/*.test.ts",
        "packages/client/src/**/*.test.ts",
        "packages/data-app/src/**/*.test.ts",
        "packages/env/src/**/*.test.ts",
        "packages/cli/skill-data/**/*.test.mjs",
      ],
    },
  },
  {
    resolve: packageSources,
    test: {
      name: "e2e",
      include: ["tests/e2e/**/*.e2e.test.ts"],
      testTimeout: 120_000,
      hookTimeout: 120_000,
      poolOptions: {
        forks: { singleFork: true },
      },
      globalSetup: ["tests/e2e/setup/global-setup.ts"],
      setupFiles: ["tests/e2e/setup/restore-each.ts"],
    },
  },
  {
    // Each test boots its own Metabase from a jar through the built `mb-env`, so it shares none of
    // the `e2e` project's Docker stack, bootstrap or snapshot restore.
    resolve: packageSources,
    test: {
      name: "env-e2e",
      include: ["packages/env/e2e/**/*.e2e.test.ts"],
      testTimeout: 600_000,
      hookTimeout: 600_000,
      poolOptions: {
        forks: { singleFork: true },
      },
    },
  },
]);
