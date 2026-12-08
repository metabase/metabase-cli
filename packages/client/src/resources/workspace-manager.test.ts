import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
import { HttpError, isHttpNotFound } from "../http/errors";
import type { ClientCredentials } from "../http/transport";
import {
  captureFetch,
  type FetchScript,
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

const BINARY_READ_HEADERS = {
  accept: "*/*",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const JSON_REQUEST_HEADERS = {
  accept: "application/json",
  "content-type": "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const WORKSPACE = {
  id: 3,
  name: "Finches",
  creator: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  databases: [
    {
      database_id: 7,
      input_schemas: ["public", "raw"],
      output_namespace: "mb__isolation_3_7",
      status: "provisioned",
    },
  ],
};

// The newest server with workspaces and without what Metabase 67 adds to them.
const SERVER_66 = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { workspaces: true },
});

// A server with database changes, so it serves both calls.
const SERVER_67 = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.67.0", major: 67, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { workspaces: true },
});

const DATABASE_CHANGES_TOO_OLD = {
  reason: "version-too-old",
  detail:
    "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.",
  feature: "workspaceDatabaseChanges",
  since: 67,
  tokenFeature: null,
  serverVersion: "v1.66.0",
};

const NOT_ATTACHED = "This database is not attached to the workspace.";

const WORKSPACE_BUSY =
  "Workspace is busy: a create or deprovision is still running on one of its databases. Nothing was changed. Retry once it finishes.";

function clientOver(responses: FetchScript) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
  });
  return { mb, capture };
}

describe("workspace manager resource wire requests", () => {
  it("sends the delete request as a bodiless DELETE accepting any content type", async () => {
    const { mb, capture } = clientOver([new Response(null, { status: 204 })]);

    await mb.workspaceManager.delete(3);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/workspace-manager/3",
        method: "DELETE",
        headers: BINARY_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("sends force as a query parameter", async () => {
    const { mb, capture } = clientOver([new Response(null, { status: 204 })]);

    await mb.workspaceManager.delete(3, { force: true });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/workspace-manager/3?force=true",
        method: "DELETE",
        headers: BINARY_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("sends the add of a database as a POST of its id", async () => {
    const { mb, capture } = clientOver([jsonResponse(WORKSPACE)]);

    await mb.workspaceManager.addDatabase(3, { database_id: 7 });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/workspace-manager/3/database",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify({ database_id: 7 }),
      },
    ]);
  });

  it("answers the workspace the add leaves", async () => {
    const { mb } = clientOver([jsonResponse(WORKSPACE)]);

    expect(await mb.workspaceManager.addDatabase(3, { database_id: 7 })).toEqual(WORKSPACE);
  });

  it("sends the remove of a database as a bodiless DELETE accepting any content type", async () => {
    const { mb, capture } = clientOver([new Response(null, { status: 204 })]);

    await mb.workspaceManager.removeDatabase(3, 7);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/workspace-manager/3/database/7",
        method: "DELETE",
        headers: BINARY_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("explains an unrouted add on a server without database changes", async () => {
    const { mb, capture } = clientOver([routeMissingResponse(), probeResponse(SERVER_66)]);

    const error = await thrownBy(() => mb.workspaceManager.addDatabase(3, { database_id: 7 }));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual(DATABASE_CHANGES_TOO_OLD);
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/workspace-manager/3/database",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("explains an unrouted remove on a server without database changes", async () => {
    const { mb, capture } = clientOver([routeMissingResponse(), probeResponse(SERVER_66)]);

    const error = await thrownBy(() => mb.workspaceManager.removeDatabase(3, 7));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual(DATABASE_CHANGES_TOO_OLD);
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/workspace-manager/3/database/7",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  // Metabase answers in plain text, which the client reads as a missing route.
  it("lets a remove's 404 for a database the workspace does not have stand as not found", async () => {
    const { mb, capture } = clientOver([
      new Response(NOT_ATTACHED, { status: 404, headers: { "content-type": "text/plain" } }),
      probeResponse(SERVER_67),
    ]);

    const error = await thrownBy(() => mb.workspaceManager.removeDatabase(3, 7));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.message).toBe(
      "This endpoint is not available on the connected Metabase: DELETE /metabase/api/ee/workspace-manager/3/database/7.",
    );
    expect(error.status).toBe(404);
    expect(error.kind).toBe("route-missing");
    expect(error.serverMessage).toBe(NOT_ATTACHED);
    expect(isHttpNotFound(error)).toBe(true);
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/workspace-manager/3/database/7",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("leaves an add refused as busy to the caller without a probe", async () => {
    const { mb, capture } = clientOver([
      jsonResponse({ message: WORKSPACE_BUSY, "error-code": "workspace_busy" }, 409),
    ]);

    const error = await thrownBy(() => mb.workspaceManager.addDatabase(3, { database_id: 7 }));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.message).toBe(WORKSPACE_BUSY);
    expect(error.status).toBe(409);
    expect(error.errorCode).toBe("workspace_busy");
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/workspace-manager/3/database",
    ]);
  });
});
