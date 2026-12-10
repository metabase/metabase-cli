import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
} from "@metabase/client/testing/fetch-capture";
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

const { default: valuesCommand, HttpServiceValueListEnvelope } = await import("./values");

const SERVER_URL = "http://mb.example.com";
const SERVICES_URL = `${SERVER_URL}/api/ee/http-service`;
const PAGES_URL = `${SERVER_URL}/data-studio/services/3`;

// A server newer than the CLI knows, so HTTP actions are there whatever the CLI's known range.
const SERVER_MAJOR = Math.max(KNOWN_RANGE.max + 1, 67);
const NEWER_NOTICE = `Metabase v0.${SERVER_MAJOR}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

const LINEAR_ID = "912P1K0v8o8pu4tx42FtX";

const LINEAR = {
  id: 3,
  entity_id: LINEAR_ID,
  name: "Linear",
  description: "Linear's GraphQL API, called with a personal API key",
  builtin: "linear",
  secrets: [
    {
      name: "linear_api_key",
      description: "A personal API key with Read permission",
      allowed_hosts: ["https://api.linear.app"],
    },
  ],
  variables: [
    { name: "linear_api_url", description: "The API root", default: "https://api.linear.app" },
  ],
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

const SLACK = {
  ...LINEAR,
  id: 5,
  entity_id: "IV7OKnQHmFV6Q2_ugBPA_",
  name: "Slack",
  builtin: "slack",
  secrets: null,
  variables: null,
  status: "ok",
  status_reasons: [],
};

const STORED = {
  service_entity_id: LINEAR_ID,
  creator_id: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

const SECRETS = [
  { ...STORED, id: 11, name: "linear_api_key", allowed_hosts: [], set: false },
  {
    ...STORED,
    id: 12,
    name: "linear_admin_key",
    allowed_hosts: ["https://admin.linear.app"],
    set: true,
  },
  { name: "Linear_Api_Key", set: false },
];

const VARIABLES = [
  { ...STORED, id: 21, name: "linear_api_url", value: null, set: false },
  { name: "linear_team", set: false },
];

const VALUES = [
  {
    kind: "secret",
    name: "linear_api_key",
    set: false,
    allowed_hosts: ["https://api.linear.app"],
    default: null,
    url: `${PAGES_URL}/secrets/11`,
  },
  {
    kind: "secret",
    name: "linear_admin_key",
    set: true,
    allowed_hosts: ["https://admin.linear.app"],
    default: null,
    url: `${PAGES_URL}/secrets/12`,
  },
  {
    kind: "secret",
    name: "Linear_Api_Key",
    set: false,
    allowed_hosts: [],
    default: null,
    url: `${PAGES_URL}/secrets/new?name=Linear_Api_Key`,
  },
  {
    kind: "variable",
    name: "linear_api_url",
    set: false,
    allowed_hosts: null,
    default: "https://api.linear.app",
    url: `${PAGES_URL}/variables/21`,
  },
  {
    kind: "variable",
    name: "linear_team",
    set: false,
    allowed_hosts: null,
    default: null,
    url: `${PAGES_URL}/variables/new?name=linear_team`,
  },
];

// A response body reads once, so each run gets responses of its own.
function answers(): FetchScript {
  return [jsonResponse([LINEAR, SLACK]), jsonResponse(SECRETS), jsonResponse(VARIABLES)];
}

const LINEAR_REQUESTS = [
  `GET ${SERVICES_URL}`,
  `GET ${SERVICES_URL}/3/secret`,
  `GET ${SERVICES_URL}/3/variable`,
];

interface CliRun {
  stdout: string;
  stderr: string;
  exitCode: number;
  requests: string[];
}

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

async function run(
  args: string[],
  script: FetchScript,
  format: "text" | "json" = "json",
): Promise<CliRun> {
  const capture = captureFetch(script);
  vi.stubGlobal("fetch", capture.fetch);
  let stdout = "";
  let stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  try {
    await runCommand(valuesCommand, { rawArgs: ["--format", format, ...args] });
  } finally {
    vi.restoreAllMocks();
  }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  return {
    stdout,
    stderr,
    exitCode,
    requests: capture.calls.map((call) => `${call.method} ${call.url}`),
  };
}

describe("http-service values", () => {
  it("lists each secret and variable of the service, with its Data Studio page, and why the service needs setup", async () => {
    const result = await run(["Linear"], answers());

    expect(parseJson(result.stdout, HttpServiceValueListEnvelope, { source: "stdout" })).toEqual({
      data: VALUES,
      returned: 5,
      offset: 0,
      total: 5,
      has_more: false,
      next_offset: null,
      status: "needs-setup",
      status_reasons: [
        "These secrets aren't set: linear_api_key.",
        "Sending the user's identity requires the JWT SSO secret, which isn't set.",
      ],
    });
    expect(result.stderr).toBe(NEWER_NOTICE);
    expect(result.exitCode).toBe(0);
    expect(result.requests).toEqual(LINEAR_REQUESTS);
  });

  it("finds the service by its entity ID", async () => {
    const result = await run([LINEAR_ID], answers());

    expect(result.exitCode).toBe(0);
    expect(result.requests).toEqual(LINEAR_REQUESTS);
  });

  it("finds the service by its name, ignoring case", async () => {
    const result = await run(["LINEAR"], answers());

    expect(result.exitCode).toBe(0);
    expect(result.requests).toEqual(LINEAR_REQUESTS);
  });

  it("prints a table of the values, then why the service needs setup, in the text format", async () => {
    const result = await run(["3"], answers(), "text");

    expect(result.stdout).toBe(
      [
        "┌──────────┬──────────────────┬───────┬──────────────────────────┬────────────────────────┬──────────────────────────────────────────────────────────────────────────────┐",
        "│ Kind     │ Name             │ Set   │ Allowed origins          │ Default                │ Page                                                                         │",
        "├──────────┼──────────────────┼───────┼──────────────────────────┼────────────────────────┼──────────────────────────────────────────────────────────────────────────────┤",
        "│ secret   │ linear_api_key   │ false │ https://api.linear.app   │                        │ http://mb.example.com/data-studio/services/3/secrets/11                      │",
        "├──────────┼──────────────────┼───────┼──────────────────────────┼────────────────────────┼──────────────────────────────────────────────────────────────────────────────┤",
        "│ secret   │ linear_admin_key │ true  │ https://admin.linear.app │                        │ http://mb.example.com/data-studio/services/3/secrets/12                      │",
        "├──────────┼──────────────────┼───────┼──────────────────────────┼────────────────────────┼──────────────────────────────────────────────────────────────────────────────┤",
        "│ secret   │ Linear_Api_Key   │ false │                          │                        │ http://mb.example.com/data-studio/services/3/secrets/new?name=Linear_Api_Key │",
        "├──────────┼──────────────────┼───────┼──────────────────────────┼────────────────────────┼──────────────────────────────────────────────────────────────────────────────┤",
        "│ variable │ linear_api_url   │ false │                          │ https://api.linear.app │ http://mb.example.com/data-studio/services/3/variables/21                    │",
        "├──────────┼──────────────────┼───────┼──────────────────────────┼────────────────────────┼──────────────────────────────────────────────────────────────────────────────┤",
        "│ variable │ linear_team      │ false │                          │                        │ http://mb.example.com/data-studio/services/3/variables/new?name=linear_team  │",
        "└──────────┴──────────────────┴───────┴──────────────────────────┴────────────────────────┴──────────────────────────────────────────────────────────────────────────────┘",
        "Linear needs setup on this instance. These secrets aren't set: linear_api_key. Sending the user's identity requires the JWT SSO secret, which isn't set.",
        "",
      ].join("\n"),
    );
    expect(result.exitCode).toBe(0);
  });

  it("says a service that needs nothing more is set up, in the text format", async () => {
    const result = await run(
      ["Slack"],
      [jsonResponse([LINEAR, SLACK]), jsonResponse([]), jsonResponse([])],
      "text",
    );

    expect(result.stdout).toBe("(no results)\nSlack is set up on this instance.\n");
    expect(result.exitCode).toBe(0);
    expect(result.requests).toEqual([
      `GET ${SERVICES_URL}`,
      `GET ${SERVICES_URL}/5/secret`,
      `GET ${SERVICES_URL}/5/variable`,
    ]);
  });

  it("refuses a service no id, entity ID or name matches", async () => {
    const result = await run(["GitHub"], [jsonResponse([LINEAR, SLACK])], "text");

    expect(result.stderr).toBe(
      `${NEWER_NOTICE}no service has the id, entity ID or name "GitHub"; mb http-service list lists them\n`,
    );
    expect(result.exitCode).toBe(1);
    expect(result.requests).toEqual([`GET ${SERVICES_URL}`]);
  });
});
