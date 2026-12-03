import { afterEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@metabase/client/client";
import { jsonResponse, probeResponse } from "@metabase/client/testing/fetch-capture";
import { PROBE_PATH } from "@metabase/client/version/probe";
import { createServerProfile } from "@metabase/client/version/profile";

import { fetchSchemaFiles } from "./schema-files";

const FILES = [{ path: "src/metabase.schema.ts", contents: "export {};\n" }];
const ACTION_IDS = ["AAAAAAAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBBBBBBB"];
const SCHEMA_URL = "https://mb.example.com/api/ee/apps/generate/schema";

function clientOn(major: number) {
  const urls: string[] = [];
  const server = createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: `v1.${major}.0`, major, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures: { "data-apps": true },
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
        return jsonResponse(FILES);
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
    const { mb, urls } = clientOn(66);

    const files = await fetchSchemaFiles(mb, ACTION_IDS);

    expect(files).toEqual(FILES);
    expect(urls).toEqual([`${SCHEMA_URL}?action-ids=${ACTION_IDS[0]}&action-ids=${ACTION_IDS[1]}`]);
  });

  it("sends no action-ids when the manifest lists none", async () => {
    const { mb, urls } = clientOn(66);

    await fetchSchemaFiles(mb, []);

    expect(urls).toEqual([SCHEMA_URL]);
  });

  it("leaves action-ids out on an instance that predates HTTP actions, and says so", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const { mb, urls } = clientOn(65);

    const files = await fetchSchemaFiles(mb, ACTION_IDS);

    expect(files).toEqual(FILES);
    expect(urls).toEqual([SCHEMA_URL]);
    expect(stderr).toHaveBeenCalledTimes(1);
    expect(stderr).toHaveBeenCalledWith(
      "This Metabase predates HTTP actions, so the schema has no httpActions for the 2 actions in allowed_actions. Upgrade the instance to type them.\n",
    );
  });
});
