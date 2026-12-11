import { describe, expect, it } from "vitest";

import { createClient } from "../client";
import type { ClientCredentials } from "../http/transport";
import {
  captureFetch,
  jsonResponse,
  probeResponse,
  TEST_USER_AGENT,
} from "../testing/fetch-capture";
import { PROBE_PATH } from "../version/probe";
import { createServerProfile } from "../version/profile";

const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com/metabase",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const JSON_READ_HEADERS = {
  accept: "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const CACHED_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.64.2", major: 64, patch: 2 },
  date: null,
  hash: null,
  tokenFeatures: null,
});

const UPGRADED_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.65.1", major: 65, patch: 1 },
  date: null,
  hash: null,
  tokenFeatures: null,
});

describe("session resource wire contract", () => {
  it("reads the session properties afresh under a profile handed in", async () => {
    const capture = captureFetch([probeResponse(UPGRADED_SERVER)]);
    const mb = createClient(CREDENTIALS, {
      userAgent: TEST_USER_AGENT,
      fetchImpl: capture.fetch,
      server: CACHED_SERVER,
    });

    const properties = await mb.session.properties();

    expect({ properties, calls: capture.calls }).toEqual({
      properties: { version: { tag: "v1.65.1" } },
      calls: [
        {
          url: `https://mb.example.com/metabase${PROBE_PATH}`,
          method: "GET",
          headers: JSON_READ_HEADERS,
          body: null,
        },
      ],
    });
  });
});

const ANALYTICS_UUID = "6f1c2b7e-0d4a-4b8e-9a51-3c2e7d9f0a11";

describe("session settings by the shape of the server that answers", () => {
  function clientAnswering(properties: object) {
    const capture = captureFetch([jsonResponse(properties)]);
    return createClient(CREDENTIALS, { userAgent: TEST_USER_AGENT, fetchImpl: capture.fetch });
  }

  it("reads remote-sync-enabled from a server without gitSyncSettingNames as git-sync-enabled", async () => {
    const mb = clientAnswering({
      version: { tag: "v1.66.0" },
      "has-user-setup": true,
      "setup-token": null,
      "analytics-uuid": ANALYTICS_UUID,
      "mcp-enabled?": false,
      "ai-features-enabled?": true,
      "remote-sync-enabled": true,
    });

    expect(await mb.session.settings()).toEqual({
      version: { tag: "v1.66.0" },
      "has-user-setup": true,
      "setup-token": null,
      "analytics-uuid": ANALYTICS_UUID,
      "mcp-enabled?": false,
      "ai-features-enabled?": true,
      "git-sync-enabled": true,
    });
  });

  it("reads a server before 60.1 by both its AI-switch shape and its git-sync setting names", async () => {
    const mb = clientAnswering({
      version: { tag: "v1.60.0" },
      "has-user-setup": true,
      "setup-token": null,
      "analytics-uuid": ANALYTICS_UUID,
      "remote-sync-enabled": null,
    });

    expect(await mb.session.settings()).toEqual({
      version: { tag: "v1.60.0" },
      "has-user-setup": true,
      "setup-token": null,
      "analytics-uuid": ANALYTICS_UUID,
      "mcp-enabled?": null,
      "ai-features-enabled?": null,
      "git-sync-enabled": null,
    });
  });
});
