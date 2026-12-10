import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseJson } from "@metabase/client/json";
import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";

import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../../core/auth/temp-config-home";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

const { default: listCommand, HttpServiceListEnvelope } = await import("./list");

const SERVER_URL = "http://mb.example.com";

// A server newer than the CLI knows, so HTTP actions are there whatever the CLI's known range.
const SERVER_MAJOR = Math.max(KNOWN_RANGE.max + 1, 67);

const LINEAR = {
  id: 3,
  entity_id: "912P1K0v8o8pu4tx42FtX",
  name: "Linear",
  description: "Linear's GraphQL API, called with a personal API key",
  builtin: "linear",
  secrets: [{ name: "linear_api_key", allowed_hosts: ["https://api.linear.app"] }],
  variables: [{ name: "linear_api_url", default: "https://api.linear.app" }],
  request: { url: "{{variables.linear_api_url}}/graphql" },
  response: { cache: { ttl_seconds: 300 } },
  action_count: 2,
  status: "needs-setup",
  status_reasons: [
    "These secrets aren't set: linear_api_key.",
    "Sending the user's identity requires the JWT SSO secret, which isn't set.",
  ],
  can_write: false,
};

const CRM = {
  ...LINEAR,
  id: 4,
  entity_id: "cRmSeRvIcE0ExAmPlE0x1",
  name: "CRM",
  description: null,
  builtin: null,
  secrets: null,
  variables: null,
  request: { url: "https://crm.example.com" },
  response: null,
  action_count: 0,
  status: "ok",
  status_reasons: [],
};

let home: TempConfigHome;
let previousExitCode: typeof process.exitCode;

beforeEach(async () => {
  hoisted.store.clear();
  home = setupTempConfigHome();
  for (const name of ["URL", "API_KEY", "PROFILE"]) {
    delete process.env[`MB_${name}`];
    delete process.env[`METABASE_${name}`];
  }
  previousExitCode = process.exitCode;
  process.exitCode = 0;
  await seedProbedProfile("default", probeAt(SERVER_MAJOR, { "data-apps": true }), {
    url: SERVER_URL,
    apiKey: "secret-key",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  home.cleanup();
  process.exitCode = previousExitCode;
});

async function stdoutOf(format: "text" | "json"): Promise<string> {
  const capture = captureFetch([jsonResponse([CRM, LINEAR])]);
  vi.stubGlobal("fetch", capture.fetch);
  let stdout = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  try {
    await runCommand(listCommand, { rawArgs: ["--format", format] });
  } finally {
    vi.restoreAllMocks();
  }
  expect(capture.calls.map((call) => call.url)).toEqual([`${SERVER_URL}/api/ee/http-service`]);
  return stdout;
}

describe("http-service list", () => {
  it("lists each service with whether Metabase ships it, its status, why it needs setup and how many actions call it", async () => {
    const stdout = await stdoutOf("json");

    expect(parseJson(stdout, HttpServiceListEnvelope, { source: "stdout" })).toEqual({
      data: [
        {
          id: 4,
          entity_id: "cRmSeRvIcE0ExAmPlE0x1",
          name: "CRM",
          description: null,
          builtin: null,
          status: "ok",
          status_reasons: [],
          action_count: 0,
        },
        {
          id: 3,
          entity_id: "912P1K0v8o8pu4tx42FtX",
          name: "Linear",
          description: "Linear's GraphQL API, called with a personal API key",
          builtin: "linear",
          status: "needs-setup",
          status_reasons: [
            "These secrets aren't set: linear_api_key.",
            "Sending the user's identity requires the JWT SSO secret, which isn't set.",
          ],
          action_count: 2,
        },
      ],
      returned: 2,
      offset: 0,
      total: 2,
      has_more: false,
      next_offset: null,
    });
  });

  it("prints whether Metabase ships each service, and why one needs setup after its status, in the text format", async () => {
    expect(await stdoutOf("text")).toBe(
      [
        "┌────┬───────────────────────┬────────┬──────────┬─────────────┬─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┬─────────┐",
        "│ ID │ Entity ID             │ Name   │ Type     │ Status      │ Reasons                                                                                                             │ Actions │",
        "├────┼───────────────────────┼────────┼──────────┼─────────────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼─────────┤",
        "│ 4  │ cRmSeRvIcE0ExAmPlE0x1 │ CRM    │ Custom   │ ok          │                                                                                                                     │ 0       │",
        "├────┼───────────────────────┼────────┼──────────┼─────────────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┼─────────┤",
        "│ 3  │ 912P1K0v8o8pu4tx42FtX │ Linear │ Built-in │ needs-setup │ These secrets aren't set: linear_api_key. Sending the user's identity requires the JWT SSO secret, which isn't set. │ 2       │",
        "└────┴───────────────────────┴────────┴──────────┴─────────────┴─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┴─────────┘",
        "",
      ].join("\n"),
    );
  });
});
