import { afterEach, assert, describe, expect, it, vi } from "vitest";

import { createClient } from "../client";
import { ResponseShapeError, TimeoutError } from "../errors";
import { HttpError } from "../http/errors";
import type { ClientCredentials } from "../http/transport";
import type { Page } from "../paginate";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
  premiumRefusalResponse,
  probeResponse,
  routeMissingResponse,
  TEST_USER_AGENT,
  thrownBy,
} from "../testing/fetch-capture";
import {
  type Answer,
  HANG,
  scriptedFetch,
  timedFailure,
  timeoutOnTimers,
} from "../testing/slow-fetch";
import { CapabilityError } from "../version/capability-error";
import { PROBE_PATH } from "../version/probe";
import { createServerProfile, type ServerProfile } from "../version/profile";

const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com/metabase",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const CARD_NODE = {
  id: 7,
  type: "card",
  data: {
    name: "Orders by month",
    type: "question",
    display: "line",
    database_id: 1,
    view_count: 12,
    collection_id: null,
    collection: { id: "root", name: "Our analytics", authority_level: null, is_personal: false },
    dashboard_id: null,
    dashboard: null,
    document_id: null,
    document: null,
  },
  dependents_count: null,
};

const TABLE_NODE = {
  id: 3,
  type: "table",
  data: { name: "ORDERS", display_name: "Orders", description: null, db_id: 1, schema: "PUBLIC" },
  dependents_count: { question: 2, model: 1 },
};

const BROKEN_CARD = { id: CARD_NODE.id, type: CARD_NODE.type, data: CARD_NODE.data };

const GRAPH = {
  nodes: [CARD_NODE, TABLE_NODE],
  edges: [
    { from_entity_type: "card", from_entity_id: 7, to_entity_type: "table", to_entity_id: 3 },
  ],
};

const BREAKING_TABLE = {
  ...TABLE_NODE,
  dependents_errors: [
    {
      id: 41,
      analyzed_entity_type: "card",
      analyzed_entity_id: 7,
      error_type: "missing-column",
      error_detail: "TOTAL",
      source_entity_type: "table",
      source_entity_id: 3,
    },
  ],
};

const JSON_READ_HEADERS = {
  accept: "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.64.0", major: 64, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { dependencies: true },
});

const UNLICENSED_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.64.0", major: 64, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { dependencies: false },
});

const V58_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.58.0", major: 58, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { dependencies: true },
});

// The first generation with the item listings.
const V59_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.59.0", major: 59, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { dependencies: true },
});

// The last generation whose backfill status carries `complete` alone.
const V65_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.65.0", major: 65, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { dependencies: true },
});

// The first generation to report the entities the job gave up on, and the last without a manual backfill.
const V66_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { dependencies: true },
});

const DEV_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "development", tag: "v1.67.0-SNAPSHOT" },
  date: null,
  hash: null,
  tokenFeatures: { dependencies: true },
});

const UNLICENSED_DEV_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "development", tag: "v1.67.0-SNAPSHOT" },
  date: null,
  hash: null,
  tokenFeatures: { dependencies: false },
});

const BACKFILL_STATUS_WITH_FAILURES = {
  complete: false,
  failed: [
    { type: "card", id: 42 },
    { type: "transform", id: 5 },
  ],
};

function clientOver(responses: FetchScript, server: ServerProfile = SERVER) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server,
  });
  return { mb, capture };
}

async function collectPages<T>(pages: AsyncIterable<Page<T>>): Promise<Page<T>[]> {
  const collected: Page<T>[] = [];
  for await (const page of pages) {
    collected.push(page);
  }
  return collected;
}

describe("dependency resource wire requests", () => {
  it("sends the graph request with the entity in the query", async () => {
    const { mb, capture } = clientOver([jsonResponse(GRAPH)]);

    await mb.dependency.graph("card", 7);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/dependencies/graph?type=card&id=7",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("sends the dependents request with every filter, repeating the key of each array", async () => {
    const { mb, capture } = clientOver([jsonResponse([CARD_NODE])]);

    await mb.dependency.dependents("table", 3, {
      "dependent-types": ["card", "dashboard"],
      "dependent-card-types": ["question"],
      broken: true,
      query: "orders",
      "include-personal-collections": false,
      "sort-column": "view-count",
      "sort-direction": "desc",
    });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/dependencies/graph/dependents?type=table&id=3&dependent-types=card&dependent-types=dashboard&dependent-card-types=question&broken=true&query=orders&include-personal-collections=false&sort-column=view-count&sort-direction=desc",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("reports no total for the dependents listing, which the server does not count", async () => {
    const { mb } = clientOver([jsonResponse([CARD_NODE])]);

    expect(await mb.dependency.dependents("table", 3)).toEqual({ data: [CARD_NODE], total: null });
  });

  it("sends the broken request with the entity and its filters in the query", async () => {
    const { mb, capture } = clientOver([jsonResponse([BROKEN_CARD])]);

    await mb.dependency.broken("table", 3, {
      "dependent-types": ["card"],
      "dependent-card-types": ["question", "model"],
      "include-personal-collections": true,
      "sort-column": "location",
      "sort-direction": "asc",
    });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/dependencies/graph/broken?type=table&id=3&dependent-types=card&dependent-card-types=question&dependent-card-types=model&include-personal-collections=true&sort-column=location&sort-direction=asc",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("reports no total for the broken listing, which the server does not count", async () => {
    const { mb } = clientOver([jsonResponse([BROKEN_CARD])]);

    expect(await mb.dependency.broken("table", 3)).toEqual({ data: [BROKEN_CARD], total: null });
  });

  it("sends the unreferenced request with the filters plus the paging window", async () => {
    const { mb, capture } = clientOver([jsonResponse({ data: [CARD_NODE], total: 12 })]);

    const pages = mb.dependency.unreferencedPages(
      { types: ["card", "table"], "card-types": ["model"], "sort-column": "name" },
      { offset: 10, max: 2, pageSize: 2 },
    );
    await pages[Symbol.asyncIterator]().next();

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/dependencies/graph/unreferenced?types=card&types=table&card-types=model&sort-column=name&limit=2&offset=10",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("yields the unreferenced rows with the server's count on each page", async () => {
    const { mb } = clientOver([jsonResponse({ data: [CARD_NODE, TABLE_NODE], total: 2 })]);

    expect(await collectPages(mb.dependency.unreferencedPages())).toEqual([
      { items: [CARD_NODE, TABLE_NODE], total: 2 },
    ]);
  });

  it("sends the breaking request with the filters plus the paging window", async () => {
    const { mb, capture } = clientOver([jsonResponse({ data: [BREAKING_TABLE], total: 1 })]);

    const pages = mb.dependency.breakingPages(
      {
        types: ["table"],
        query: "orders",
        "include-personal-collections": true,
        "sort-column": "dependents-errors",
        "sort-direction": "desc",
      },
      { pageSize: 5 },
    );
    await pages[Symbol.asyncIterator]().next();

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/dependencies/graph/breaking?types=table&query=orders&include-personal-collections=true&sort-column=dependents-errors&sort-direction=desc&limit=5&offset=0",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("yields the breaking sources with their downstream errors and the server's count", async () => {
    const { mb } = clientOver([jsonResponse({ data: [BREAKING_TABLE], total: 1 })]);

    expect(await collectPages(mb.dependency.breakingPages())).toEqual([
      { items: [BREAKING_TABLE], total: 1 },
    ]);
  });

  it("explains a premium refusal by a fresh probe as the missing dependencies token", async () => {
    const { mb, capture } = clientOver(
      [premiumRefusalResponse("Dependencies"), probeResponse(UNLICENSED_SERVER)],
      UNLICENSED_SERVER,
    );

    const error = await thrownBy(() => mb.dependency.graph("card", 7));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.userMessage).toBe(
      "This operation requires the 'dependencies' premium feature (not enabled on this server).",
    );
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail:
        "This operation requires the 'dependencies' premium feature (not enabled on this server).",
      feature: "dependencyGraph",
      since: 58,
      tokenFeature: "dependencies",
      serverVersion: "v1.64.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/dependencies/graph?type=card&id=7",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("explains an unrouted item listing on a licensed server below its floor, naming the feature", async () => {
    const { mb, capture } = clientOver(
      [routeMissingResponse(), probeResponse(V58_SERVER)],
      V58_SERVER,
    );

    const error = await thrownBy(() => mb.dependency.dependents("table", 3));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.userMessage).toBe(
      "This operation requires Metabase v59+ (this server is v1.58.0). Upgrade Metabase to use it.",
    );
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v59+ (this server is v1.58.0). Upgrade Metabase to use it.",
      feature: "dependencyItemListings",
      since: 59,
      tokenFeature: "dependencies",
      serverVersion: "v1.58.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/dependencies/graph/dependents?type=table&id=3",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("lists dependents on the first generation with the item listings", async () => {
    const { mb, capture } = clientOver([jsonResponse([CARD_NODE])], V59_SERVER);

    await mb.dependency.dependents("table", 3, { query: "ord", broken: true });

    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/dependencies/graph/dependents?type=table&id=3&broken=true&query=ord",
    ]);
  });

  it("sends a kebab-case dependents filter on the first generation with the item listings", async () => {
    const { mb, capture } = clientOver([jsonResponse([CARD_NODE])], V59_SERVER);

    await mb.dependency.dependents("table", 3, { "dependent-types": ["card"] });

    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/dependencies/graph/dependents?type=table&id=3&dependent-types=card",
    ]);
  });

  it("sends the backfill-status request as a bare GET", async () => {
    const { mb, capture } = clientOver([jsonResponse({ complete: true, failed: [] })], DEV_SERVER);

    await mb.dependency.backfillStatus();

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/dependencies/backfill-status",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("reads the entities the job gave up on from a development build it probes", async () => {
    const capture = captureFetch([
      probeResponse(DEV_SERVER),
      jsonResponse(BACKFILL_STATUS_WITH_FAILURES),
    ]);
    const mb = createClient(CREDENTIALS, { userAgent: TEST_USER_AGENT, fetchImpl: capture.fetch });

    expect(await mb.dependency.backfillStatus()).toEqual({
      complete: false,
      failed: [
        { type: "card", id: 42 },
        { type: "transform", id: 5 },
      ],
    });
  });

  it("reads a backfill status of `complete` alone as one that cannot say what failed", async () => {
    const { mb } = clientOver([jsonResponse({ complete: true })], V65_SERVER);

    expect(await mb.dependency.backfillStatus()).toEqual({ complete: true, failed: null });
  });

  it("reads the entities the job gave up on, a data app among them, from the first release to report them", async () => {
    const { mb } = clientOver(
      [
        jsonResponse({
          complete: true,
          failed: [
            { type: "data-app", id: 7 },
            { type: "card", id: 42 },
          ],
        }),
      ],
      V66_SERVER,
    );

    expect(await mb.dependency.backfillStatus()).toEqual({
      complete: true,
      failed: [
        { type: "data-app", id: 7 },
        { type: "card", id: 42 },
      ],
    });
  });

  it("refuses a failed list from a server its profile says cannot report one", async () => {
    const { mb } = clientOver(
      [jsonResponse({ complete: true, failed: [{ type: "card", id: 42 }] })],
      V65_SERVER,
    );

    const error = await thrownBy(() => mb.dependency.backfillStatus());

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.userMessage).toBe(
      "On Metabase v1.65.0 the response shape was unexpected:\n" +
        "  failed: Invalid input: expected never, received array",
    );
  });

  it("refuses a backfill status without a failed list from a server its profile says reports one", async () => {
    const { mb } = clientOver([jsonResponse({ complete: true })], V66_SERVER);

    const error = await thrownBy(() => mb.dependency.backfillStatus());

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.userMessage).toBe(
      "On Metabase v1.66.0 the response shape was unexpected:\n" +
        "  failed: Invalid input: expected array, received undefined",
    );
  });

  it("explains an unrouted backfill status on a licensed server below its floor", async () => {
    const { mb } = clientOver([routeMissingResponse(), probeResponse(V59_SERVER)], V59_SERVER);

    const error = await thrownBy(() => mb.dependency.backfillStatus());

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v60+ (this server is v1.59.0). Upgrade Metabase to use it.",
      feature: "dependencyAsyncBackfill",
      since: 60,
      tokenFeature: "dependencies",
      serverVersion: "v1.59.0",
    });
  });

  it("sends the backfill request as a POST without a body", async () => {
    const { mb, capture } = clientOver([jsonResponse({ complete: true, failed: [] })], DEV_SERVER);

    await mb.dependency.backfill();

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/dependencies/backfill",
        method: "POST",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("answers the backfill with the status the server reports, failures included", async () => {
    const { mb } = clientOver([jsonResponse(BACKFILL_STATUS_WITH_FAILURES)], DEV_SERVER);

    expect(await mb.dependency.backfill()).toEqual({
      complete: false,
      failed: [
        { type: "card", id: 42 },
        { type: "transform", id: 5 },
      ],
    });
  });

  it("explains an unrouted backfill on the last release without it", async () => {
    const { mb, capture } = clientOver(
      [routeMissingResponse(), probeResponse(V66_SERVER)],
      V66_SERVER,
    );

    const error = await thrownBy(() => mb.dependency.backfill());

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.userMessage).toBe(
      "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.",
    );
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.",
      feature: "dependencyBackfill",
      since: 67,
      tokenFeature: "dependencies",
      serverVersion: "v1.66.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/dependencies/backfill",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("explains a premium refusal of the backfill on a development build as the missing token", async () => {
    const { mb } = clientOver(
      [premiumRefusalResponse("Dependencies"), probeResponse(UNLICENSED_DEV_SERVER)],
      UNLICENSED_DEV_SERVER,
    );

    const error = await thrownBy(() => mb.dependency.backfill());

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail:
        "This operation requires the 'dependencies' premium feature (not enabled on this server).",
      feature: "dependencyBackfill",
      since: 67,
      tokenFeature: "dependencies",
      serverVersion: "v1.67.0-SNAPSHOT",
    });
  });

  it("sends a kebab-case item-listing filter on the first generation with the item listings", async () => {
    const { mb, capture } = clientOver([jsonResponse({ data: [CARD_NODE], total: 1 })], V59_SERVER);

    await collectPages(mb.dependency.unreferencedPages({ "sort-direction": "desc" }));

    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/dependencies/graph/unreferenced?sort-direction=desc&limit=50&offset=0",
    ]);
  });
});

// Answers every timeout asked for on the fake clock: the deadline's, then each attempt's.
function fakeClock(): () => number[] {
  vi.useFakeTimers();
  const timeouts = vi.spyOn(AbortSignal, "timeout").mockImplementation(timeoutOnTimers);
  return () => timeouts.mock.calls.map(([ms]) => ms);
}

describe("dependency.backfill past one attempt", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function slowClientOver(answers: readonly Answer[]) {
    const scripted = scriptedFetch(answers);
    const mb = createClient(CREDENTIALS, {
      userAgent: TEST_USER_AGENT,
      fetchImpl: scripted.fetch,
      server: DEV_SERVER,
    });
    return { mb, calls: scripted.calls };
  }

  it("resends a backfill whose attempt timed out, answering with the resent attempt's status", async () => {
    fakeClock();
    const { mb, calls } = slowClientOver([HANG, jsonResponse(BACKFILL_STATUS_WITH_FAILURES)]);

    const backfilling = mb.dependency.backfill({ timeoutMs: 600_000 });
    await vi.runAllTimersAsync();

    expect(await backfilling).toEqual({
      complete: false,
      failed: [
        { type: "card", id: 42 },
        { type: "transform", id: 5 },
      ],
    });
    expect(calls()).toBe(2);
  });

  it("keeps resending past Node's five-minute headers limit until the caller's deadline", async () => {
    const timeouts = fakeClock();
    const { mb, calls } = slowClientOver([HANG, HANG, HANG, HANG]);

    const backfilling = timedFailure(() => mb.dependency.backfill({ timeoutMs: 600_000 }));
    await vi.runAllTimersAsync();
    const { error, elapsedMs } = await backfilling;

    expect(error).toBeInstanceOf(TimeoutError);
    assert(error instanceof TimeoutError, "expected TimeoutError");
    expect(error.message).toBe("Request timed out after 600000ms");
    expect(error.developerDetail).toEqual({ kind: "polling", timeoutMs: 600_000, attempts: 3 });
    expect(calls()).toBe(3);
    expect(timeouts()).toEqual([600_000, 290_000, 290_000, 290_000]);
    expect(elapsedMs).toBe(600_000);
  });

  it("does not resend a backfill the server answered with an error status", async () => {
    const { mb, calls } = slowClientOver([jsonResponse({ message: "Backfill failed" }, 500)]);

    const error = await thrownBy(() => mb.dependency.backfill({ timeoutMs: 600_000 }));

    expect(error).toBeInstanceOf(HttpError);
    assert(error instanceof HttpError, "expected HttpError");
    expect(error.status).toBe(500);
    expect(error.message).toContain("Backfill failed");
    expect(calls()).toBe(1);
  });
});
