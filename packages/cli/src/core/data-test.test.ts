import { assert, describe, expect, it } from "vitest";

import { createClient } from "@metabase/client/client";
import type { DataTestType } from "@metabase/client/domain/data-test";
import {
  captureFetch,
  premiumRefusalResponse,
  probeResponse,
  routeMissingResponse,
  TEST_USER_AGENT,
} from "@metabase/client/testing/fetch-capture";
import { CapabilityError } from "@metabase/client/version/capability-error";
import { createServerProfile, type ServerProfile } from "@metabase/client/version/profile";

import { isUnsupportedTestType, testRefText } from "./data-test";

describe("testRefText", () => {
  it("writes a test as its kind and id", () => {
    expect(testRefText({ type: "action", id: 9 })).toBe("action-test:9");
  });
});

const OSS_66 = createServerProfile({
  edition: "oss",
  version: { kind: "release", tag: "v0.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: null,
});

const UNLICENSED_EE_66 = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: {},
});

// What the client throws listing the tests of `type` from `server`, which refuses the list.
async function listRefusal(
  type: DataTestType,
  server: ServerProfile,
  refusal: Response,
): Promise<unknown> {
  const capture = captureFetch([refusal, probeResponse(server)]);
  const client = createClient(
    { url: "https://mb.example.com", credential: { kind: "apiKey", apiKey: "mb_data_test_key" } },
    { userAgent: TEST_USER_AGENT, fetchImpl: capture.fetch },
  );
  return client.dataTest.list(type, 12).then(
    () => null,
    (error: unknown) => error,
  );
}

const NO_TRANSFORMS_TESTING =
  "This operation requires the 'transforms-testing' premium feature (not enabled on this server).";

const UNLICENSED_SERVERS = [
  ["an OSS server, which has no route for it", OSS_66, routeMissingResponse],
  [
    "an EE server without transforms-testing",
    UNLICENSED_EE_66,
    () => premiumRefusalResponse("Transforms testing"),
  ],
] as const;

describe.each(UNLICENSED_SERVERS)("isUnsupportedTestType on %s", (_case, server, refusal) => {
  it("reads a card test list's license refusal as a type the server does not test", async () => {
    const error = await listRefusal("card", server, refusal());

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail: NO_TRANSFORMS_TESTING,
      feature: "cardTests",
      since: 66,
      tokenFeature: "transforms-testing",
      serverVersion: server.version.tag,
    });
    expect(isUnsupportedTestType("card", error)).toBe(true);
  });

  it("does not read a transform test list's license refusal as one, since no type can be tested", async () => {
    const error = await listRefusal("transform", server, refusal());

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail: NO_TRANSFORMS_TESTING,
      feature: "transformTests",
      since: 65,
      tokenFeature: "transforms-testing",
      serverVersion: server.version.tag,
    });
    expect(isUnsupportedTestType("transform", error)).toBe(false);
  });
});
