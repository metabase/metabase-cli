import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
import { HttpError } from "../http/errors";
import type { ClientCredentials } from "../http/transport";
import {
  captureFetch,
  jsonResponse,
  probeResponse,
  routeMissingResponse,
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

const JSON_REQUEST_HEADERS = {
  accept: "application/json",
  "content-type": "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const JSON_READ_HEADERS = {
  accept: "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const USER = { id: 1, first_name: "Ada", last_name: "Lovelace", common_name: "Ada Lovelace" };

const REVISION = {
  id: 41,
  timestamp: "2026-09-19T20:00:00Z",
  is_creation: false,
  is_reversion: false,
  most_recent: true,
  diff: { before: { name: "Orders" }, after: { name: "Orders by month" } },
  description: 'renamed this Card from "Orders" to "Orders by month"',
  has_multiple_changes: false,
  user: USER,
};

const ROW = {
  id: 41,
  model: "Card",
  model_id: 94,
  user_id: 1,
  object: { name: "Orders by month", archived: false },
  timestamp: "2026-09-19T20:00:00Z",
  is_creation: false,
  is_reversion: false,
  most_recent: true,
};

// The first server that revisions measures and transforms, and the one before it.
const SERVER_59 = createServerProfile({
  edition: "oss",
  version: { kind: "release", tag: "v0.59.0", major: 59, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: null,
});

const SERVER_58 = createServerProfile({
  edition: "oss",
  version: { kind: "release", tag: "v0.58.0", major: 58, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: null,
});

// The last server before card, segment, measure and action tests, licensed for the tests it does hold.
const LICENSED_65 = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.65.0", major: 65, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "transforms-testing": true },
});

const LICENSED_66 = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "transforms-testing": true },
});

const UNPROCESSABLE_STATUS = 422;

const GATED_TESTS = [
  ["card-test", "cardTests"],
  ["segment-test", "segmentTests"],
  ["measure-test", "measureTests"],
  ["action-test", "actionTests"],
] as const;

const TOO_OLD_FOR_TESTS = {
  reason: "version-too-old",
  detail:
    "This operation requires Metabase v66+ (this server is v1.65.0). Upgrade Metabase to use it.",
  since: 66,
  tokenFeature: "transforms-testing",
  serverVersion: "v1.65.0",
};

function clientOver(responses: Array<Response>, server = SERVER_59) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server,
  });
  return { mb, capture };
}

describe("revision resource wire requests", () => {
  it("sends the list request with the entity and id on the path", async () => {
    const { mb, capture } = clientOver([jsonResponse([REVISION])]);

    await mb.revision.list("card", 94);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/revision/card/94",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("reports no total for the bare-array listing, which the server does not count", async () => {
    const { mb } = clientOver([jsonResponse([REVISION])]);

    expect(await mb.revision.list("card", 94)).toEqual({ data: [REVISION], total: null });
  });

  it("explains a rejected measure entity on a server without measures", async () => {
    const { mb, capture } = clientOver(
      [
        jsonResponse(
          {
            errors: {
              entity: "value must be one of: card, dashboard, document, segment, transform.",
            },
          },
          400,
        ),
        probeResponse(SERVER_58),
      ],
      SERVER_58,
    );

    const error = await thrownBy(() => mb.revision.list("measure", 3));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v59+ (this server is v0.58.0). Upgrade Metabase to use it.",
      feature: "measures",
      since: 59,
      tokenFeature: null,
      serverVersion: "v0.58.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/revision/measure/3",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("lists a card's revisions on the oldest supported server without asking it", async () => {
    const { mb, capture } = clientOver([jsonResponse([REVISION])], SERVER_58);

    await mb.revision.list("card", 94);

    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/revision/card/94",
    ]);
  });

  it("posts the revert with the entity, id and revision id as the body", async () => {
    const { mb, capture } = clientOver([jsonResponse(REVISION)]);

    await mb.revision.revert({ entity: "card", id: 94, revision_id: 40 });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/revision/revert",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: '{"entity":"card","id":94,"revision_id":40}',
      },
    ]);
  });

  it("reads a detailed answer as a revert that changed the entity", async () => {
    const { mb } = clientOver([jsonResponse({ ...REVISION, is_reversion: true })]);

    expect(await mb.revision.revert({ entity: "card", id: 94, revision_id: 40 })).toEqual({
      outcome: "reverted",
      revision: { ...REVISION, is_reversion: true },
    });
  });

  it("reads a bare stored row as a revert to the state the entity was already in", async () => {
    const { mb } = clientOver([jsonResponse(ROW)]);

    expect(await mb.revision.revert({ entity: "card", id: 94, revision_id: 41 })).toEqual({
      outcome: "unchanged",
      revision: ROW,
    });
  });

  // A 422 is no feature's refusal, so the client sends no probe to explain it.
  it("surfaces a data test's refusal of a revert as the server's message and code, asking nothing more", async () => {
    const message = "Data tests on this database require a writable connection.";
    const { mb, capture } = clientOver(
      [
        jsonResponse(
          { message, "error-code": "card-test.shared-write-login" },
          UNPROCESSABLE_STATUS,
        ),
      ],
      LICENSED_66,
    );

    const error = await thrownBy(() =>
      mb.revision.revert({ entity: "card-test", id: 34, revision_id: 2 }),
    );

    assert(error instanceof HttpError, "expected HttpError");
    expect([error.status, error.errorCode, error.userMessage]).toEqual([
      UNPROCESSABLE_STATUS,
      "card-test.shared-write-login",
      message,
    ]);
    expect(capture.calls).toHaveLength(1);
  });

  it("explains a rejected transform entity on a server without transforms", async () => {
    const { mb, capture } = clientOver(
      [
        jsonResponse(
          { errors: { entity: "value must be one of: card, dashboard, document, segment." } },
          400,
        ),
        probeResponse(SERVER_58),
      ],
      SERVER_58,
    );

    const error = await thrownBy(() =>
      mb.revision.revert({ entity: "transform", id: 5, revision_id: 2 }),
    );

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v59+ (this server is v0.58.0). Upgrade Metabase to use it.",
      feature: "transforms",
      since: 59,
      tokenFeature: null,
      serverVersion: "v0.58.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/revision/revert",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it.each(GATED_TESTS)("explains an unrouted %s listing by %s", async (entity, feature) => {
    const { mb, capture } = clientOver(
      [routeMissingResponse(), probeResponse(LICENSED_65)],
      LICENSED_65,
    );

    const error = await thrownBy(() => mb.revision.list(entity, 34));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({ ...TOO_OLD_FOR_TESTS, feature });
    expect(capture.calls.map((call) => call.url)).toEqual([
      `https://mb.example.com/metabase/api/revision/${entity}/34`,
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it.each(GATED_TESTS)(
    "explains a rejected %s entity on a revert by %s",
    async (entity, feature) => {
      const { mb } = clientOver(
        [
          jsonResponse(
            {
              errors: {
                entity:
                  "value must be one of: card, dashboard, document, measure, segment, transform, transform-test.",
              },
            },
            400,
          ),
          probeResponse(LICENSED_65),
        ],
        LICENSED_65,
      );

      const error = await thrownBy(() => mb.revision.revert({ entity, id: 34, revision_id: 2 }));

      assert(error instanceof CapabilityError, "expected CapabilityError");
      expect(error.developerDetail).toEqual({ ...TOO_OLD_FOR_TESTS, feature });
    },
  );
});
