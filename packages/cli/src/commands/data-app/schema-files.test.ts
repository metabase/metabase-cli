import { afterEach, assert, describe, expect, it, vi } from "vitest";

import { createClient } from "@metabase/client/client";
import {
  jsonResponse,
  premiumRefusalResponse,
  probeResponse,
} from "@metabase/client/testing/fetch-capture";
import { CapabilityError } from "@metabase/client/version/capability-error";
import { PROBE_PATH } from "@metabase/client/version/probe";
import { createServerProfile } from "@metabase/client/version/profile";

import { fetchSchemaFiles } from "./schema-files";

const FILES = [{ path: "src/metabase.schema.ts", contents: "export {};\n" }];
const ACTION_IDS = ["AAAAAAAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBBBBBBB"];
const SCHEMA_URL = "https://mb.example.com/api/ee/apps/generate/schema";

function clientOn(major: number, dataApps = true) {
  const urls: string[] = [];
  const server = createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: `v1.${major}.0`, major, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures: { "data-apps": dataApps },
  });
  const mb = createClient(
    { url: "https://mb.example.com", credential: { kind: "apiKey", apiKey: "mb_test_key" } },
    {
      userAgent: "mb-test/1.0.0",
      server,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith(PROBE_PATH)) {
          return probeResponse(server);
        }
        urls.push(url);
        return dataApps ? jsonResponse(FILES) : premiumRefusalResponse("Data apps");
      },
    },
  );
  return { mb, urls };
}

describe("fetchSchemaFiles", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends the manifest's allowed actions as action-ids", async () => {
    const { mb, urls } = clientOn(67);

    const files = await fetchSchemaFiles(mb, ACTION_IDS);

    expect(files).toEqual(FILES);
    expect(urls).toEqual([`${SCHEMA_URL}?action-ids=${ACTION_IDS[0]}&action-ids=${ACTION_IDS[1]}`]);
  });

  it("sends no action-ids when the manifest lists none", async () => {
    const { mb, urls } = clientOn(67);

    await fetchSchemaFiles(mb, []);

    expect(urls).toEqual([SCHEMA_URL]);
  });

  it("leaves action-ids out on an instance that predates HTTP actions, and says so", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const { mb, urls } = clientOn(66);

    const files = await fetchSchemaFiles(mb, ACTION_IDS);

    expect(files).toEqual(FILES);
    expect(urls).toEqual([SCHEMA_URL]);
    expect(stderr).toHaveBeenCalledTimes(1);
    expect(stderr).toHaveBeenCalledWith(
      "This Metabase predates HTTP actions, so the schema leaves out the app's allowed_http_actions (2 actions). Upgrade Metabase to type them.\n",
    );
  });

  it("counts a single listed action as one", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const { mb } = clientOn(66);

    await fetchSchemaFiles(mb, ACTION_IDS.slice(0, 1));

    expect(stderr).toHaveBeenCalledWith(
      "This Metabase predates HTTP actions, so the schema leaves out the app's allowed_http_actions (1 action). Upgrade Metabase to type them.\n",
    );
  });

  it("refuses an instance without the data-apps license as such, not as one that predates HTTP actions", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const { mb, urls } = clientOn(67, false);

    const error = await fetchSchemaFiles(mb, ACTION_IDS).catch((caught: unknown) => caught);

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail:
        "This operation requires the 'data-apps' premium feature (not enabled on this server).",
      feature: "dataAppHttpActions",
      since: 67,
      tokenFeature: "data-apps",
      serverVersion: "v1.67.0",
    });
    expect(stderr).not.toHaveBeenCalled();
    expect(urls).toEqual([]);
  });
});
