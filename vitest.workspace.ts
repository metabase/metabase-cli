import { fileURLToPath } from "node:url";

import { defineWorkspace } from "vitest/config";

const CLIENT_SRC = fileURLToPath(new URL("./packages/client/src", import.meta.url));
const SKILL_DATA = fileURLToPath(new URL("./packages/cli/skill-data", import.meta.url));
const TEMPLATE_SRC = fileURLToPath(
  new URL("./packages/cli/skill-data/data-app/template/src", import.meta.url),
);

// `@metabase/client`'s export map names its built output, which is what a consumer installs. In this
// workspace every importer reads the source, matching the `paths` mapping in the root tsconfig.
const clientSource = {
  alias: [
    { find: /^@metabase\/client$/, replacement: `${CLIENT_SRC}/index.ts` },
    { find: /^@metabase\/client\//, replacement: `${CLIENT_SRC}/` },
  ],
};

export default defineWorkspace([
  {
    resolve: clientSource,
    test: {
      name: "unit",
      include: [
        "packages/cli/src/**/*.test.ts",
        "packages/client/src/**/*.test.ts",
        "packages/env/src/**/*.test.ts",
        "packages/cli/skill-data/**/*.test.mjs",
      ],
    },
  },
  {
    resolve: {
      alias: {
        "@cli/skill-data": SKILL_DATA,
        // The template's own `@/` alias, which its tsconfig and vitest.config.ts set for an app.
        "@": TEMPLATE_SRC,
      },
    },
    test: {
      name: "data-app-template",
      include: ["tests/data-app-template/**/*.test.{ts,tsx}"],
      environment: "jsdom",
      setupFiles: ["packages/cli/skill-data/data-app/template/src/test/setup.ts"],
    },
  },
  {
    resolve: clientSource,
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
    resolve: clientSource,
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
