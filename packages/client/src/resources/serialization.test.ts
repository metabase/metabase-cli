import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
import type { ClientCredentials } from "../http/transport";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
  premiumRefusalResponse,
  probeResponse,
  TEST_USER_AGENT,
  thrownBy,
} from "../testing/fetch-capture";
import { CapabilityError } from "../version/capability-error";
import { createServerProfile, type ServerProfile } from "../version/profile";

const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com/metabase",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const UPLOAD_HEADERS = {
  accept: "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

// The capture reads a part as text, so the archive is text here; the client sends its bytes as they are.
const ARCHIVE_TEXT = "archive bytes";
const ARCHIVE = new TextEncoder().encode(ARCHIVE_TEXT);

const ARCHIVE_PART = {
  name: "file",
  value: ARCHIVE_TEXT,
  filename: "archive.tgz",
  contentType: "application/gzip",
};

const FAILED_REPORT = {
  status: "failed",
  summary: { errors: 1, warnings: 0, files: 2 },
  rules: {
    "schema-error-type": {
      severity: "error",
      description: "The entity does not match its model's schema.",
    },
  },
  results: [
    {
      rule_id: "schema-error-type",
      file: "collections/data_actions/update_order.yaml",
      message: "Action does not match its schema",
      detail: "entity_id: should be a 21-character NanoID",
    },
  ],
};

const PASSED_REPORT = {
  status: "passed",
  summary: { errors: 0, warnings: 0, files: 1 },
  rules: {},
  results: [],
};

function serverWith(tokenFeatures: Record<string, boolean>): ServerProfile {
  return createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: "v1.67.0", major: 67, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures,
  });
}

const SERVER = serverWith({ serialization: true });
const UNLICENSED_SERVER = serverWith({ serialization: false });

function clientOver(responses: FetchScript, server: ServerProfile = SERVER) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server,
  });
  return { mb, capture };
}

describe("serialization resource wire requests", () => {
  it("uploads the archive to lint as multipart form data and reads the report", async () => {
    const { mb, capture } = clientOver([jsonResponse(FAILED_REPORT)]);

    const report = await mb.serialization.lint(ARCHIVE);

    expect(report).toEqual(FAILED_REPORT);
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/serialization/lint",
        method: "POST",
        headers: UPLOAD_HEADERS,
        body: { parts: [ARCHIVE_PART] },
      },
    ]);
  });

  it("uploads the archive to normalize and reads the report with the files an export writes", async () => {
    const normalized = {
      ...PASSED_REPORT,
      files: [
        {
          source: "collections/data_actions/update_order.yaml",
          path: "collections/data_actions/update_order.yaml",
          content: "name: Update order\n",
        },
      ],
    };
    const { mb, capture } = clientOver([jsonResponse(normalized)]);

    const report = await mb.serialization.normalize(ARCHIVE);

    expect(report).toEqual(normalized);
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/serialization/normalize",
        method: "POST",
        headers: UPLOAD_HEADERS,
        body: { parts: [ARCHIVE_PART] },
      },
    ]);
  });

  it("uploads the archive to import and answers the import's log", async () => {
    const { mb, capture } = clientOver([
      new Response("Import finished", { headers: { "content-type": "text/plain" } }),
    ]);

    const log = await mb.serialization.import(ARCHIVE);

    expect(log).toBe("Import finished");
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/serialization/import",
        method: "POST",
        headers: { ...UPLOAD_HEADERS, accept: "text/*" },
        body: { parts: [ARCHIVE_PART] },
      },
    ]);
  });

  it("explains a premium refusal as the missing serialization token", async () => {
    const { mb } = clientOver(
      [premiumRefusalResponse("Serialization"), probeResponse(UNLICENSED_SERVER)],
      UNLICENSED_SERVER,
    );

    const error = await thrownBy(() => mb.serialization.lint(ARCHIVE));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail:
        "This operation requires the 'serialization' premium feature (not enabled on this server).",
      feature: "serializationLint",
      since: 67,
      tokenFeature: "serialization",
      serverVersion: "v1.67.0",
    });
  });
});
