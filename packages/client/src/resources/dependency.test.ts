import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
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

function clientOver(responses: FetchScript, server: ServerProfile = SERVER) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server,
  });
  return { mb, capture };
}

interface EntityRef {
  type: string;
  id: number;
}

function findingError(source: EntityRef, analyzed: EntityRef) {
  return {
    id: 41,
    analyzed_entity_type: analyzed.type,
    analyzed_entity_id: analyzed.id,
    error_type: "missing-column",
    error_detail: "TOTAL",
    source_entity_type: source.type,
    source_entity_id: source.id,
  };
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

  it("sends a kebab-case item-listing filter on the first generation with the item listings", async () => {
    const { mb, capture } = clientOver([jsonResponse({ data: [CARD_NODE], total: 1 })], V59_SERVER);

    await collectPages(mb.dependency.unreferencedPages({ "sort-direction": "desc" }));

    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/dependencies/graph/unreferenced?sort-direction=desc&limit=50&offset=0",
    ]);
  });
});

describe("dependency readers on a server whose graph holds data tests", () => {
  const V66_SERVER = createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures: { dependencies: true },
  });

  const NEEDS_DATA_TEST_GRAPH =
    "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.";

  const TESTED_TRANSFORM = {
    id: 2,
    type: "transform",
    data: { name: "mart_linear_project" },
    dependents_count: { table: 1, "transform-test": 1 },
  };

  const TESTED_CARD = {
    id: 138,
    type: "card",
    data: { name: "Projects", type: "question" },
    dependents_count: { "data-app": 1, "question-test": 1 },
  };

  const TRANSFORM_TEST = {
    id: 11,
    type: "transform-test",
    data: {
      name: "mart_linear_project: finding counts",
      transform: { id: 2, name: "mart_linear_project" },
    },
    dependents_count: null,
  };

  const TESTED_TABLE = {
    id: 256,
    type: "table",
    data: { name: "mart_linear_project", display_name: "Linear Project" },
    dependents_count: { "segment-test": 1, question: 1, segment: 2, "question-test": 1 },
  };

  const TEST_FIXTURE = {
    id: 16,
    type: "test-fixture",
    data: { name: "linear projects fixture" },
    dependents_count: { "model-test": 1, "metric-test": 1, "measure-test": 1, "action-test": 1 },
  };

  const FIXTURE_TABLE = { ...TESTED_TABLE, dependents_count: { "test-fixture": 1 } };

  it("reads a graph whose nodes count their transform tests and card tests", async () => {
    const graph = {
      nodes: [TESTED_TRANSFORM, TESTED_CARD],
      edges: [
        {
          from_entity_type: "card",
          from_entity_id: 138,
          to_entity_type: "transform",
          to_entity_id: 2,
        },
      ],
    };
    const { mb } = clientOver([jsonResponse(graph)]);

    expect(await mb.dependency.graph("card", 138)).toEqual(graph);
  });

  it("reads dependents that hold a transform test and count segment and card tests", async () => {
    const { mb } = clientOver([jsonResponse([TESTED_TABLE, TRANSFORM_TEST])]);

    expect(await mb.dependency.dependents("transform", 2)).toEqual({
      data: [TESTED_TABLE, TRANSFORM_TEST],
      total: null,
    });
  });

  it("reads a test fixture's graph whose nodes count model, metric, measure and action tests and fixtures", async () => {
    const graph = {
      nodes: [TEST_FIXTURE, FIXTURE_TABLE],
      edges: [
        {
          from_entity_type: "test-fixture",
          from_entity_id: 16,
          to_entity_type: "table",
          to_entity_id: 256,
        },
      ],
    };
    const { mb } = clientOver([jsonResponse(graph)]);

    expect(await mb.dependency.graph("test-fixture", 16)).toEqual(graph);
  });

  it("reads breaking sources whose errors are a refused test or name a segment as the source", async () => {
    const tableSource = {
      ...TESTED_TABLE,
      dependents_errors: [findingError({ type: "table", id: 256 }, { type: "card", id: 7 })],
    };
    const refusedTestSource = {
      ...TESTED_TRANSFORM,
      dependents_errors: [
        {
          ...findingError({ type: "transform", id: 2 }, { type: "transform-test", id: 11 }),
          error_type: "test-refusal",
          error_detail: "This test can no longer run as written.",
        },
      ],
    };
    const segmentSource = {
      id: 4,
      type: "segment",
      data: { name: "Big projects", description: null, table_id: 256 },
      dependents_count: { question: 1 },
      dependents_errors: [findingError({ type: "segment", id: 4 }, { type: "card", id: 7 })],
    };
    const rows = [tableSource, refusedTestSource, segmentSource];
    const { mb } = clientOver([jsonResponse({ data: rows, total: 3 })]);

    expect(await collectPages(mb.dependency.breakingPages())).toEqual([{ items: rows, total: 3 }]);
  });

  it("explains an older server's refusal of a data test as the entity, naming the feature", async () => {
    const { mb } = clientOver(
      [jsonResponse({ errors: { type: "invalid type" } }, 400), probeResponse(V66_SERVER)],
      V66_SERVER,
    );

    const error = await thrownBy(() => mb.dependency.dependents("transform-test", 11));

    assert(error instanceof CapabilityError);
    expect(error.userMessage).toBe(
      `${NEEDS_DATA_TEST_GRAPH}\nMetabase answered 400: type: invalid type`,
    );
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail: NEEDS_DATA_TEST_GRAPH,
      feature: "dataTestDependencyGraph",
      since: 67,
      tokenFeature: null,
      serverVersion: "v1.66.0",
    });
  });

  it("explains an older server's refusal of a test fixture in a dependent-types filter, naming the feature", async () => {
    const { mb } = clientOver(
      [
        jsonResponse({ errors: { "dependent-types": "invalid type" } }, 400),
        probeResponse(V66_SERVER),
      ],
      V66_SERVER,
    );

    const error = await thrownBy(() =>
      mb.dependency.dependents("table", 256, { "dependent-types": ["test-fixture"] }),
    );

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.userMessage).toBe(
      `${NEEDS_DATA_TEST_GRAPH}\nMetabase answered 400: dependent-types: invalid type`,
    );
  });

  it("explains an older server's refusal of a card test in a types filter, naming the feature", async () => {
    const { mb } = clientOver(
      [jsonResponse({ errors: { types: "invalid type" } }, 400), probeResponse(V66_SERVER)],
      V66_SERVER,
    );

    const error = await thrownBy(() =>
      collectPages(mb.dependency.unreferencedPages({ types: ["card-test"] })),
    );

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.userMessage).toBe(
      `${NEEDS_DATA_TEST_GRAPH}\nMetabase answered 400: types: invalid type`,
    );
  });

  it("leaves an older server's refusal of a card in a types filter as its own error", async () => {
    const { mb } = clientOver(
      [jsonResponse({ errors: { types: "invalid type" } }, 400), probeResponse(V66_SERVER)],
      V66_SERVER,
    );

    const error = await thrownBy(() =>
      collectPages(mb.dependency.unreferencedPages({ types: ["card"] })),
    );

    assert(error instanceof HttpError, "expected HttpError");
    expect([error.status, error.message]).toEqual([400, "types: invalid type"]);
  });
});
