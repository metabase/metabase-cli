import { setTimeout } from "node:timers/promises";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  jsonResponse,
  premiumRefusalResponse,
  probeResponse,
} from "@metabase/client/testing/fetch-capture";
import { createServerProfile } from "@metabase/client/version/profile";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import testListCommand from "./list";

const UNLICENSED_EE_66 = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: {},
});

const PROBE_PATH = "/api/session/properties";
const TRANSFORM_TESTS_PATH = "/api/ee/transform-test";

// Long enough for every other type's refusal to arrive before the transform tests'.
const TRANSFORM_REFUSAL_DELAY_MS = 20;

const NO_TRANSFORMS_TESTING =
  "This operation requires the 'transforms-testing' premium feature (not enabled on this server).";

// An EE 66 server without `transforms-testing`, which refuses every test list as a paid feature and
// refuses transform tests last, so a list failing on the first refusal it hears names another type.
function stubUnlicensedServer(): void {
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const path = new URL(input instanceof Request ? input.url : input).pathname;
    if (path === PROBE_PATH) {
      return probeResponse(UNLICENSED_EE_66);
    }
    if (path === TRANSFORM_TESTS_PATH) {
      await setTimeout(TRANSFORM_REFUSAL_DELAY_MS);
    }
    return premiumRefusalResponse("Transforms testing");
  });
}

function refusalOf(feature: string, since: number): unknown {
  return {
    ok: false,
    error: {
      category: "capability",
      code: "server.feature-missing",
      message: NO_TRANSFORMS_TESTING,
      remedies: [],
      exitCode: 2,
      detail: {
        reason: "missing-token-feature",
        detail: NO_TRANSFORMS_TESTING,
        feature,
        since,
        tokenFeature: "transforms-testing",
        serverVersion: "v1.66.0",
      },
    },
  };
}

describe("test list command", () => {
  let home: TempConfigHome;
  let stderr: string;
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    home = setupTempConfigHome();
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    stderr = "";
    process.env["MB_URL"] = "https://mb.example.com";
    process.env["MB_API_KEY"] = "mb_list_test_key";
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
    vi.spyOn(process.stdout, "write").mockReturnValue(true);
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
    delete process.env["MB_VERBOSE"];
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

  describe("on a server without transforms-testing", () => {
    beforeEach(() => {
      process.env["MB_VERBOSE"] = "1";
      stubUnlicensedServer();
    });

    it.each([
      ["--type card", ["--type", "card"]],
      ["--id card:12", ["--id", "card:12"]],
    ])("refuses %s for the card tests it names", async (_case, flags) => {
      await runCommand(testListCommand, { rawArgs: [...flags, "--json"] });

      expect(process.exitCode).toBe(2);
      expect(parseJson(stderr, z.unknown())).toEqual(refusalOf("cardTests", 66));
    });

    it("refuses a list of every type for the transform tests every type needs", async () => {
      await runCommand(testListCommand, { rawArgs: ["--json"] });

      expect(process.exitCode).toBe(2);
      expect(parseJson(stderr, z.unknown())).toEqual(refusalOf("transformTests", 65));
    });
  });
});
