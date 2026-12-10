import { describe, expect, it } from "vitest";

import { childEnvironment } from "./handoff";

const HANDOFF = { url: "http://127.0.0.1:53804", apiKey: "mb_key", runId: "OI65Cm" };

describe("childEnvironment", () => {
  it("points mb at the throwaway Metabase and removes the secrets and the worktree", () => {
    expect(
      childEnvironment(
        {
          PATH: "/usr/bin",
          MB_URL: "https://prod.example.com",
          MB_API_KEY: "mb_prod",
          MB_PROFILE: "prod",
          MB_PREMIUM_EMBEDDING_TOKEN: "license",
          OP_SERVICE_ACCOUNT_TOKEN: "op",
          MB_WORKTREE_ID: "7",
          MB_RUN_MODE: "dev",
        },
        HANDOFF,
      ),
    ).toEqual({
      PATH: "/usr/bin",
      MB_RUN_MODE: "dev",
      MB_URL: "http://127.0.0.1:53804",
      MB_API_KEY: "mb_key",
      MB_PROFILE: "env-OI65Cm",
      MB_CLI_DISABLE_KEYRING: "1",
    });
  });

  it("adds the handoff to an environment that has none of it", () => {
    expect(childEnvironment({ HOME: "/home/me" }, HANDOFF)).toEqual({
      HOME: "/home/me",
      MB_URL: "http://127.0.0.1:53804",
      MB_API_KEY: "mb_key",
      MB_PROFILE: "env-OI65Cm",
      MB_CLI_DISABLE_KEYRING: "1",
    });
  });
});
