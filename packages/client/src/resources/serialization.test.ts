import { afterEach, assert, describe, expect, it, vi } from "vitest";

import { createClient } from "../client";
import { HttpError } from "../http/errors";
import type { ClientCredentials, GuardedRequest } from "../http/transport";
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

const BINARY_UPLOAD_HEADERS = { ...UPLOAD_HEADERS, accept: "*/*" };

const BINARY_READ_HEADERS = {
  accept: "*/*",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const ENTITY_FILE_PATTERNS = [
  "collections/**/*.yaml",
  "data_apps/**/data_app.yaml",
  "databases/**/*.yaml",
];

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

function serverWith(tokenFeatures: Record<string, boolean>, major = 67): ServerProfile {
  return createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: `v1.${major}.0`, major, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures,
  });
}

const SERVER = serverWith({ serialization: true });
const UNLICENSED_SERVER = serverWith({ serialization: false });
const SERVER_66 = serverWith({ serialization: true }, 66);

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

  it("uploads the archive to normalize and answers the archive Metabase sends back", async () => {
    const normalized = new Uint8Array([31, 139, 8, 0, 1, 2, 3]);
    const { mb, capture } = clientOver([
      new Response(normalized, { status: 200, headers: { "content-type": "application/gzip" } }),
    ]);

    const answer = await mb.serialization.normalize(ARCHIVE);

    expect(answer).toEqual({ status: "normalized", archive: normalized });
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/serialization/normalize",
        method: "POST",
        headers: BINARY_UPLOAD_HEADERS,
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

  it("shows a guard lint and normalize as reads, since neither changes anything on the server", async () => {
    const seen: GuardedRequest[] = [];
    const capture = captureFetch([
      jsonResponse(FAILED_REPORT),
      new Response(new Uint8Array([31, 139]), {
        status: 200,
        headers: { "content-type": "application/gzip" },
      }),
    ]);
    const mb = createClient(CREDENTIALS, {
      userAgent: TEST_USER_AGENT,
      fetchImpl: capture.fetch,
      server: SERVER,
      guard: (request) => {
        seen.push(request);
        return undefined;
      },
    });

    await mb.serialization.lint(ARCHIVE);
    await mb.serialization.normalize(ARCHIVE);

    expect(seen.map(({ method, readOnly }) => ({ method, readOnly }))).toEqual([
      { method: "POST", readOnly: true },
      { method: "POST", readOnly: true },
    ]);
  });

  it("passes on Metabase 66's own refusal of an archive to lint, as 66 serves lint", async () => {
    const { mb } = clientOver(
      [jsonResponse({ message: "No source dir detected" }, 400), probeResponse(SERVER_66)],
      SERVER_66,
    );

    const error = await thrownBy(() => mb.serialization.lint(ARCHIVE));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.message).toContain("No source dir detected");
  });

  it("passes on Metabase 66's own refusal of an archive to normalize, as 66 serves normalize", async () => {
    const { mb } = clientOver(
      [jsonResponse({ message: "No source dir detected" }, 400), probeResponse(SERVER_66)],
      SERVER_66,
    );

    const error = await thrownBy(() => mb.serialization.normalize(ARCHIVE));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.message).toContain("No source dir detected");
  });

  it("passes on a failed read of the patterns on Metabase 66, which has the setting", async () => {
    const { mb } = clientOver(
      [jsonResponse({ message: "Something went wrong" }, 500), probeResponse(SERVER_66)],
      SERVER_66,
    );

    const error = await thrownBy(() => mb.serialization.entityFilePatterns({ retries: 0 }));

    assert(error instanceof HttpError, "expected HttpError");
  });

  it("answers the reason Metabase gives for refusing the archive to normalize", async () => {
    const { mb } = clientOver([
      new Response("Failed to read file: collections/broken.yaml", {
        status: 422,
        headers: { "content-type": "text/plain" },
      }),
    ]);

    const answer = await mb.serialization.normalize(ARCHIVE);

    expect(answer).toEqual({
      status: "refused",
      reason: "Failed to read file: collections/broken.yaml",
    });
  });

  it("reads the patterns of the entity files from their setting", async () => {
    const { mb, capture } = clientOver([jsonResponse(ENTITY_FILE_PATTERNS)]);

    const patterns = await mb.serialization.entityFilePatterns();

    expect(patterns).toEqual(ENTITY_FILE_PATTERNS);
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/setting/serialization-entity-files",
        method: "GET",
        headers: BINARY_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("answers null for the patterns of the entity files on a server without their setting", async () => {
    const { mb } = clientOver([
      jsonResponse({ message: "Unknown setting: :serialization-entity-files" }, 500),
    ]);

    const patterns = await mb.serialization.entityFilePatterns({ retries: 0 });

    expect(patterns).toBeNull();
  });

  it("explains a failed read of the patterns on a server without the serialization token", async () => {
    const { mb } = clientOver(
      [jsonResponse({ message: "Something went wrong" }, 500), probeResponse(UNLICENSED_SERVER)],
      UNLICENSED_SERVER,
    );

    const error = await thrownBy(() => mb.serialization.entityFilePatterns({ retries: 0 }));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toMatchObject({
      reason: "missing-token-feature",
      feature: "serializationLint",
    });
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
      since: 66,
      tokenFeature: "serialization",
      serverVersion: "v1.67.0",
    });
  });
});

// A request Metabase never answers, so only its deadline can end it.
function unanswered(): Promise<Response> {
  return new Promise(() => {});
}

describe("serialization resource deadlines", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("gives lint and normalize a deadline just before Node gives up waiting for headers", async () => {
    vi.useFakeTimers();
    const timers = vi.spyOn(globalThis, "setTimeout");
    // Fake timers don't drive the runtime's own AbortSignal.timeout, so it is rebuilt on one they do.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => {
        controller.abort(new DOMException("The operation timed out.", "TimeoutError"));
      }, ms);
      return controller.signal;
    });
    const { mb } = clientOver([unanswered, unanswered]);

    void mb.serialization.lint(ARCHIVE);
    void mb.serialization.normalize(ARCHIVE);
    await vi.advanceTimersByTimeAsync(0);

    const started = timers.mock.calls.map(([, ms]) => ms);
    expect(started.filter((ms) => ms === 290_000)).toHaveLength(2);
  });
});
