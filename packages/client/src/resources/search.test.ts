import { assert, describe, expect, it, vi } from "vitest";

import { createClient } from "../client";
import { ConfigError } from "../errors";
import { HttpError } from "../http/errors";
import type { ClientCredentials, SkippedPreflight } from "../http/transport";
import {
  captureFetch,
  jsonResponse,
  probeResponse,
  TEST_USER_AGENT,
  thrownBy,
} from "../testing/fetch-capture";
import { CapabilityError } from "../version/capability-error";
import { PROBE_PATH } from "../version/probe";
import { createServerProfile } from "../version/profile";

const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com/metabase",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const SEARCH_RESULT = {
  id: 7,
  name: "Orders",
  model: "card",
  description: null,
  archived: false,
  collection: { id: 3, name: "Reports", authority_level: null, type: null },
};

const JSON_READ_HEADERS = {
  accept: "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const PROBE_URL = `https://mb.example.com/metabase${PROBE_PATH}`;

const CURATING_SERVER = createServerProfile({
  edition: "oss",
  version: { kind: "release", tag: "v0.67.0", major: 67, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: {},
});

const OLDER_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { content_verification: true },
});

const VERIFICATION_ON_CURATING_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.67.0", major: 67, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { content_verification: true },
});

function clientOver(responses: Array<Response>) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
  });
  return { mb, capture };
}

describe("search resource wire requests", () => {
  it.each([OLDER_SERVER, VERIFICATION_ON_CURATING_SERVER])(
    "keeps JavaScript input verified-only on $version.tag",
    async (profile) => {
      const { mb, capture } = clientOver([
        probeResponse(profile),
        jsonResponse({ data: [], total: 0 }),
      ]);
      const legacyParams = { q: "orders", verified: true };

      await mb.search.query(legacyParams);

      expect(capture.calls.map((call) => call.url)).toEqual([
        PROBE_URL,
        "https://mb.example.com/metabase/api/search?q=orders&verified=true",
      ]);
    },
  );

  it.each([OLDER_SERVER, VERIFICATION_ON_CURATING_SERVER])(
    "requires the verification license on $version.tag",
    async (licensedProfile) => {
      const profile = createServerProfile({
        edition: "ee",
        version: licensedProfile.version,
        date: null,
        hash: null,
        tokenFeatures: { official_collections: true, content_verification: false },
      });
      const { mb, capture } = clientOver([probeResponse(profile)]);
      const legacyParams = { q: "orders", verified: true };

      const error = await thrownBy(() => mb.search.query(legacyParams));

      assert(error instanceof CapabilityError);
      expect(error.developerDetail.feature).toBe("contentVerification");
      expect(capture.calls.map((call) => call.url)).toEqual([PROBE_URL]);
    },
  );

  it.each([
    { curated: false, verified: true, query: "&verified=true" },
    { curated: true, verified: false, query: "&curated=true" },
    { curated: false, verified: false, query: "" },
  ])("sends only enabled filters: %j", async ({ curated, verified, query }) => {
    const responses = [jsonResponse({ data: [], total: 0 })];
    if (curated || verified) {
      responses.unshift(probeResponse(VERIFICATION_ON_CURATING_SERVER));
    }
    const { mb, capture } = clientOver(responses);
    await mb.search.query({ q: "orders", curated, verified });
    expect(capture.calls.at(-1)?.url).toBe(
      `https://mb.example.com/metabase/api/search?q=orders${query}`,
    );
  });

  it("refuses two enabled filters before any request", async () => {
    const filters = { curated: true, verified: true };
    const { mb, capture } = clientOver([]);

    await expect(mb.search.query({ q: "orders", ...filters })).rejects.toThrow(ConfigError);

    expect(capture.calls).toEqual([]);
  });

  it("omits a disabled legacy filter without probing", async () => {
    const { mb, capture } = clientOver([jsonResponse({ data: [], total: 0 })]);
    const legacyParams = { q: "orders", verified: false };

    await mb.search.query(legacyParams);

    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/search?q=orders",
    ]);
  });

  it("checks the verification license using a fresh profile instead of cached data", async () => {
    const capture = captureFetch([
      probeResponse(OLDER_SERVER),
      jsonResponse({ data: [], total: 0 }),
    ]);
    const mb = createClient(CREDENTIALS, {
      userAgent: TEST_USER_AGENT,
      fetchImpl: capture.fetch,
      server: CURATING_SERVER,
    });
    const legacyParams = { q: "orders", verified: true };

    await mb.search.query(legacyParams);

    expect(capture.calls.map((call) => call.url)).toEqual([
      PROBE_URL,
      "https://mb.example.com/metabase/api/search?q=orders&verified=true",
    ]);
  });

  it("keeps an ordinary v67 validation error instead of reporting a missing verification license", async () => {
    const { mb, capture } = clientOver([
      probeResponse(VERIFICATION_ON_CURATING_SERVER),
      jsonResponse({ message: "Invalid search query" }, 400),
    ]);

    const error = await thrownBy(() => mb.search.query({ q: "orders", verified: true }));

    assert(error instanceof HttpError);
    expect(error.status).toBe(400);
    expect(capture.calls).toHaveLength(2);
  });

  it("retains the legacy spelling when the caller explicitly skips an unverifiable profile", async () => {
    const capture = captureFetch([
      jsonResponse({ message: "Probe forbidden" }, 403),
      jsonResponse({ data: [], total: 0 }),
    ]);
    const skipped = vi.fn<(event: SkippedPreflight) => void>();
    const mb = createClient(CREDENTIALS, {
      userAgent: TEST_USER_AGENT,
      fetchImpl: capture.fetch,
      server: CURATING_SERVER,
      onPreflightSkipped: skipped,
    });

    await mb.search.query({ q: "orders", verified: true });

    expect(skipped).toHaveBeenCalledTimes(1);
    expect(skipped).toHaveBeenCalledWith(expect.objectContaining({ kind: "unverified" }));
    expect(capture.calls.map((call) => call.url)).toEqual([
      PROBE_URL,
      "https://mb.example.com/metabase/api/search?q=orders&verified=true",
    ]);
  });

  it("fails a legacy call when its profile cannot be verified and no override was supplied", async () => {
    const { mb, capture } = clientOver([jsonResponse({ message: "Probe forbidden" }, 403)]);

    const error = await thrownBy(() => mb.search.query({ q: "orders", verified: true }));

    assert(error instanceof HttpError);
    expect(error.status).toBe(403);
    expect(capture.calls.map((call) => call.url)).toEqual([PROBE_URL]);
  });

  it("preserves the caller's explicit override of an older server's license refusal", async () => {
    const profile = createServerProfile({
      edition: "oss",
      version: OLDER_SERVER.version,
      date: null,
      hash: null,
      tokenFeatures: {},
    });
    const capture = captureFetch([probeResponse(profile), jsonResponse({ data: [], total: 0 })]);
    const skipped = vi.fn<(event: SkippedPreflight) => void>();
    const mb = createClient(CREDENTIALS, {
      userAgent: TEST_USER_AGENT,
      fetchImpl: capture.fetch,
      onPreflightSkipped: skipped,
    });

    await mb.search.query({ q: "orders", verified: true });

    expect(skipped).toHaveBeenCalledTimes(1);
    expect(skipped).toHaveBeenCalledWith({ kind: "refused", refusal: expect.any(CapabilityError) });
    expect(capture.calls.map((call) => call.url)).toEqual([
      PROBE_URL,
      "https://mb.example.com/metabase/api/search?q=orders&verified=true",
    ]);
  });

  it("does not treat an aborted legacy call as permission to skip its version check", async () => {
    const capture = captureFetch([]);
    const skipped = vi.fn<(event: SkippedPreflight) => void>();
    const mb = createClient(CREDENTIALS, {
      userAgent: TEST_USER_AGENT,
      fetchImpl: capture.fetch,
      onPreflightSkipped: skipped,
    });

    await expect(
      mb.search.query({ verified: true }, { signal: AbortSignal.abort() }),
    ).rejects.toThrow();

    expect(skipped).not.toHaveBeenCalled();
    expect(capture.calls).toEqual([]);
  });

  it("sends every search parameter, repeating the models and created_by keys per value", async () => {
    const { mb, capture } = clientOver([
      probeResponse(CURATING_SERVER),
      jsonResponse({ data: [SEARCH_RESULT], total: 1 }),
    ]);

    await mb.search.query({
      q: "orders",
      models: ["card", "dashboard"],
      archived: true,
      limit: 20,
      offset: 40,
      table_db_id: 2,
      curated: true,
      collection: 7,
      created_by: [3, 4],
      search_native_query: true,
      include_metadata: true,
      include_dashboard_questions: true,
    });

    expect(capture.calls).toEqual([
      { url: PROBE_URL, method: "GET", headers: JSON_READ_HEADERS, body: null },
      {
        url: "https://mb.example.com/metabase/api/search?q=orders&models=card&models=dashboard&archived=true&limit=20&offset=40&table_db_id=2&curated=true&collection=7&created_by=3&created_by=4&search_native_query=true&include_metadata=true&include_dashboard_questions=true",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("refuses the curated filter before the wire on an older server that drops it", async () => {
    const { mb, capture } = clientOver([probeResponse(OLDER_SERVER)]);

    const error = await thrownBy(() => mb.search.query({ q: "orders", curated: true }));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.",
      feature: "curatedSearch",
      since: 67,
      tokenFeature: null,
      serverVersion: "v1.66.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([PROBE_URL]);
  });

  it("sends an uncurated search without asking the server what it grants", async () => {
    const { mb, capture } = clientOver([jsonResponse({ data: [], total: 0 })]);

    await mb.search.query({ q: "orders", curated: false });

    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/search?q=orders",
    ]);
  });

  it("omits every unset search parameter from the query string", async () => {
    const { mb, capture } = clientOver([jsonResponse({ data: [], total: 0 })]);

    await mb.search.query({ q: "orders" });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/search?q=orders",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("returns the server's slice alongside its count across the whole result set", async () => {
    const { mb } = clientOver([jsonResponse({ data: [SEARCH_RESULT], total: 137 })]);

    const page = await mb.search.query({ q: "orders", limit: 1 });

    expect(page).toEqual({ data: [SEARCH_RESULT], total: 137 });
  });
});
