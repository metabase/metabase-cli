import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseJson } from "@metabase/client/json";
import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";

import { readProfileRecord } from "../../core/auth/storage";
import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import { StoredApiKey } from "../../output/views/api-key";
import { captureWrites } from "../../output/write-capture";
import apiKeyCreateCommand from "./create";

// Its password, `12/ss`, holds an unencoded `/`, so the URL parses with `ada` as its host.
const MISREAD_URL = "http://ada:12/ss@h.example";

const KEY = {
  id: 7,
  name: "ci",
  masked_key: "mb_FAKE...",
  group: { id: 2, name: "Administrators" },
  created_at: "2026-03-04T05:06:07Z",
  updated_at: "2026-03-04T05:06:07Z",
};

describe("api-key create command", () => {
  let home: TempConfigHome;

  beforeEach(() => {
    home = setupTempConfigHome();
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
    process.env["MB_URL"] = MISREAD_URL;
    process.env["MB_API_KEY"] = "mb_admin-key";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
  });

  it("shows no part of the password in the URL of the profile it saves, and saves the URL whole", async () => {
    vi.stubGlobal(
      "fetch",
      captureFetch([jsonResponse({ ...KEY, unmasked_key: "mb_ci-key" })]).fetch,
    );
    const stdout = captureWrites(process.stdout);

    await runCommand(apiKeyCreateCommand, {
      rawArgs: [
        "--body",
        '{"name":"ci","group_id":2}',
        "--save-as-profile",
        "ci",
        "--json",
        "--full",
      ],
    });

    expect(parseJson(stdout.join(""), StoredApiKey)).toEqual({
      ...KEY,
      scope: null,
      profile: "ci",
      url: "http://***@h.example",
    });
    expect((await readProfileRecord("ci"))?.url).toBe(MISREAD_URL);
  });
});
