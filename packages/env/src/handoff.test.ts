import { describe, expect, it } from "vitest";

import { childEnv, forSecretManager, mbEnv, secretValues, withoutSecrets } from "./handoff";

const HANDOFF = {
  url: "http://127.0.0.1:53804",
  apiKey: "mb_throwaway",
  runId: "ab12cd34",
  secretVariables: [],
};

describe("childEnv", () => {
  it("points mb at the throwaway and removes the worktree and the secrets", () => {
    expect(
      childEnv(
        {
          PATH: "/usr/bin",
          HOME: "/home/person",
          MB_URL: "https://prod.example.com",
          MB_API_KEY: "mb_prod",
          MB_PROFILE: "prod",
          MB_WORKTREE_ID: "7",
          METABASE_WORKTREE_ID: "8",
          MB_PREMIUM_EMBEDDING_TOKEN: "license",
          OP_SERVICE_ACCOUNT_TOKEN: "ops",
          OP_CONNECT_TOKEN: "connect",
          OP_CONNECT_HOST: "https://connect.example.com",
          OP_SESSION_my: "session",
          METASTORE_DEV_SERVER_URL: "https://store.example.com",
          MB_RUN_MODE: "dev",
        },
        HANDOFF,
      ),
    ).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/person",
      OP_CONNECT_HOST: "https://connect.example.com",
      MB_RUN_MODE: "dev",
      MB_URL: "http://127.0.0.1:53804",
      MB_API_KEY: "mb_throwaway",
      MB_PROFILE: "env-ab12cd34",
      MB_CLI_DISABLE_KEYRING: "1",
    });
  });

  it("removes each variable --db read a secret from, and keeps the rest", () => {
    expect(
      childEnv(
        { PATH: "/usr/bin", WAREHOUSE_URL: "postgres://u:p@h/db", OTHER_URL: "kept" },
        { ...HANDOFF, secretVariables: ["WAREHOUSE_URL"] },
      ),
    ).toEqual({
      PATH: "/usr/bin",
      OTHER_URL: "kept",
      MB_URL: "http://127.0.0.1:53804",
      MB_API_KEY: "mb_throwaway",
      MB_PROFILE: "env-ab12cd34",
      MB_CLI_DISABLE_KEYRING: "1",
    });
  });

  it("removes every selection the caller made under the deprecated METABASE_ names", () => {
    expect(
      childEnv(
        {
          PATH: "/usr/bin",
          METABASE_URL: "https://prod.example.com",
          METABASE_API_KEY: "mb_prod",
          METABASE_PROFILE: "prod",
          METABASE_WORKTREE_ID: "8",
          METABASE_VERBOSE: "1",
        },
        HANDOFF,
      ),
    ).toEqual({
      PATH: "/usr/bin",
      METABASE_VERBOSE: "1",
      MB_URL: "http://127.0.0.1:53804",
      MB_API_KEY: "mb_throwaway",
      MB_PROFILE: "env-ab12cd34",
      MB_CLI_DISABLE_KEYRING: "1",
    });
  });

  it("leaves the caller's environment as it was", () => {
    const parent = { MB_WORKTREE_ID: "7" };

    childEnv(parent, HANDOFF);

    expect(parent).toEqual({ MB_WORKTREE_ID: "7" });
  });
});

describe("withoutSecrets", () => {
  it("keeps every variable but the secrets, for git, java and mb", () => {
    expect(
      withoutSecrets({
        PATH: "/usr/bin",
        GIT_DIR: "/repo/.git",
        MB_PREMIUM_EMBEDDING_TOKEN: "license",
        METASTORE_DEV_SERVER_URL: "https://store.example.com",
        OP_SERVICE_ACCOUNT_TOKEN: "ops",
      }),
    ).toEqual({ PATH: "/usr/bin", GIT_DIR: "/repo/.git" });
  });
});

describe("forSecretManager", () => {
  it("keeps the 1Password tokens op signs in with, and drops the license token and the store URL", () => {
    expect(
      forSecretManager({
        PATH: "/usr/bin",
        MB_PREMIUM_EMBEDDING_TOKEN: "license",
        METASTORE_DEV_SERVER_URL: "https://store.example.com",
        OP_SERVICE_ACCOUNT_TOKEN: "ops",
        OP_SESSION_my: "session",
        WAREHOUSE_URL: "postgres://u:p@h/db",
      }),
    ).toEqual({
      PATH: "/usr/bin",
      OP_SERVICE_ACCOUNT_TOKEN: "ops",
      OP_SESSION_my: "session",
      WAREHOUSE_URL: "postgres://u:p@h/db",
    });
  });
});

describe("secretValues", () => {
  it("answers the values of the secrets that are set", () => {
    expect(
      secretValues({
        PATH: "/usr/bin",
        MB_PREMIUM_EMBEDDING_TOKEN: "license",
        METASTORE_DEV_SERVER_URL: "https://store.example.com",
        OP_SERVICE_ACCOUNT_TOKEN: "",
      }),
    ).toEqual(["license", "https://store.example.com"]);
  });
});

describe("mbEnv", () => {
  it("keeps the caller's environment but the secrets and what picks a Metabase, and turns the keychain off", () => {
    expect(
      mbEnv({
        PATH: "/usr/bin",
        HOME: "/home/person",
        XDG_CONFIG_HOME: "/home/person/.config",
        MB_URL: "https://prod.example.com",
        MB_API_KEY: "mb_prod",
        MB_PROFILE: "prod",
        MB_WORKTREE_ID: "7",
        METABASE_URL: "https://legacy.example.com",
        METABASE_API_KEY: "mb_legacy",
        METABASE_PROFILE: "legacy",
        METABASE_WORKTREE_ID: "8",
        MB_PREMIUM_EMBEDDING_TOKEN: "license",
        METASTORE_DEV_SERVER_URL: "https://store.example.com",
        OP_SERVICE_ACCOUNT_TOKEN: "ops",
        MB_CLI_DISABLE_KEYRING: "0",
        MB_VERBOSE: "1",
      }),
    ).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/person",
      XDG_CONFIG_HOME: "/home/person/.config",
      MB_VERBOSE: "1",
      MB_CLI_DISABLE_KEYRING: "1",
    });
  });
});
