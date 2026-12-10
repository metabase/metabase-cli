import { describe, expect, it } from "vitest";

import { childEnv } from "./handoff";

describe("childEnv", () => {
  it("points mb at the throwaway and removes the worktree and the secrets", () => {
    const parent = {
      PATH: "/usr/bin",
      HOME: "/home/person",
      MB_URL: "https://prod.example.com",
      MB_API_KEY: "mb_prod",
      MB_PROFILE: "prod",
      MB_WORKTREE_ID: "7",
      METABASE_WORKTREE_ID: "8",
      MB_PREMIUM_EMBEDDING_TOKEN: "license",
      OP_SERVICE_ACCOUNT_TOKEN: "ops",
    };

    expect(
      childEnv(parent, { url: "http://127.0.0.1:4000", apiKey: "mb_throwaway", runId: "ab12" }),
    ).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/person",
      MB_URL: "http://127.0.0.1:4000",
      MB_API_KEY: "mb_throwaway",
      MB_PROFILE: "env-ab12",
      MB_CLI_DISABLE_KEYRING: "1",
    });
  });

  it("leaves the caller's environment as it was", () => {
    const parent = { MB_WORKTREE_ID: "7" };

    childEnv(parent, { url: "http://127.0.0.1:4000", apiKey: "mb_throwaway", runId: "ab12" });

    expect(parent).toEqual({ MB_WORKTREE_ID: "7" });
  });
});
