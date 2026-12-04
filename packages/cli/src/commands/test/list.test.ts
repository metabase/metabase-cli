import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import testListCommand from "./list";

describe("test list command", () => {
  let home: TempConfigHome;

  beforeEach(() => {
    home = setupTempConfigHome();
    process.env["MB_URL"] = "https://mb.example.com";
    process.env["MB_API_KEY"] = "mb_list_test_key";
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
    vi.spyOn(process.stdout, "write").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
  });

  it.each(["card", "segment", "measure", "action"])(
    "lists the %s tests of archived entities on request",
    async (type) => {
      const capture = captureFetch([jsonResponse([])]);
      vi.stubGlobal("fetch", capture.fetch);

      await runCommand(testListCommand, { rawArgs: ["--type", type, "--include-archived"] });

      expect(capture.calls.map((call) => call.url)).toEqual([
        `https://mb.example.com/api/ee/${type}-test?include-archived=true`,
      ]);
    },
  );
});
