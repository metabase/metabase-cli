import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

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

const { default: unsetValueCommand } = await import("./unset-value");

const SERVER_URL = "http://mb.example.com";
const SERVICES_URL = `${SERVER_URL}/api/ee/http-service`;

// A server newer than the CLI knows, so HTTP actions are there whatever the CLI's known range.
const SERVER_MAJOR = Math.max(KNOWN_RANGE.max + 1, 67);
const NEWER_NOTICE = `Metabase v0.${SERVER_MAJOR}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

const LINEAR_ID = "912P1K0v8o8pu4tx42FtX";

const LINEAR = {
  id: 3,
  entity_id: LINEAR_ID,
  name: "Linear",
  description: "Linear's GraphQL API, called with a personal API key",
  icon: "linear",
  builtin: "linear",
  secrets: null,
  variables: [
    { name: "linear_api_url", description: "The API root", default: "https://api.linear.app" },
  ],
  request: { url: "{{variables.linear_api_url}}/graphql" },
  action_count: 2,
  status: "ok",
  can_write: false,
};

// A custom service that lists no details of the variables its actions use.
const CRM = {
  ...LINEAR,
  id: 4,
  entity_id: "cRmSeRvIcE0ExAmPlE0x1",
  name: "CRM",
  icon: null,
  builtin: null,
  variables: null,
  request: { url: "{{variables.crm_base_url}}/api" },
  can_write: true,
};

const SET_VARIABLE = {
  id: 21,
  service_entity_id: LINEAR_ID,
  name: "linear_api_url",
  value: "https://linear.example.com",
  creator_id: 1,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  set: true,
};

const UNSET_VARIABLE = { ...SET_VARIABLE, value: null, set: false };

interface CliRun {
  stdout: string;
  stderr: string;
  exitCode: number;
  requests: string[];
  sent: unknown[];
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

async function run(args: string[], script: FetchScript = []): Promise<CliRun> {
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
    await runCommand(unsetValueCommand, { rawArgs: ["--format", "text", ...args] });
  } finally {
    vi.restoreAllMocks();
  }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  return {
    stdout,
    stderr,
    exitCode,
    requests: capture.calls.map((call) => `${call.method} ${call.url}`),
    sent: capture.calls.flatMap((call) =>
      typeof call.body === "string"
        ? [parseJson(call.body, z.unknown(), { source: "request" })]
        : [],
    ),
  };
}

describe("http-service unset-value", () => {
  it("unsets a stored variable with a null value, so that its service's default applies", async () => {
    const result = await run(
      ["Linear", "--variable", "linear_api_url"],
      [jsonResponse([LINEAR, CRM]), jsonResponse([SET_VARIABLE]), jsonResponse(UNSET_VARIABLE)],
    );

    expect(result).toEqual({
      stdout:
        "Unset the variable linear_api_url of Linear; its default https://api.linear.app applies.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/variable`,
        `PUT ${SERVICES_URL}/3/variable/21`,
      ],
      sent: [{ value: null }],
    });
  });

  it("says that what uses a variable without a default fails until it is set again", async () => {
    const stored = { ...SET_VARIABLE, service_entity_id: CRM.entity_id, name: "crm_base_url" };

    const result = await run(
      ["CRM", "--variable", "crm_base_url"],
      [
        jsonResponse([LINEAR, CRM]),
        jsonResponse([stored]),
        jsonResponse({ ...stored, value: null, set: false }),
      ],
    );

    expect(result.stdout).toBe(
      "Unset the variable crm_base_url of CRM; it has no default, so what uses it fails until it is set again.\n",
    );
  });

  it.each([
    [
      ["Linear", "--secret", "linear_api_key"],
      "a secret has no unset: mb http-service delete-value <service> --secret <name> deletes it, and what uses its name sees it as not set",
    ],
    [["Linear"], "give --variable <name>"],
    [
      ["Linear", "--variable", "1st_url"],
      "--variable must start with a letter and hold only letters, digits and underscores",
    ],
  ])("refuses %j before calling Metabase", async (args, message) => {
    const result = await run(args);

    expect(result).toEqual({
      stdout: "",
      stderr: `${message}\n`,
      exitCode: 2,
      requests: [],
      sent: [],
    });
  });
});
