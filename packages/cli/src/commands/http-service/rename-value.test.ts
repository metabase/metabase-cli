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

const { default: renameValueCommand } = await import("./rename-value");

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
  action_count: 2,
  status: "needs-setup",
  status_reasons: ["These secrets aren't set: linear_api_key."],
  can_write: false,
};

const STORED = {
  service_entity_id: LINEAR_ID,
  creator_id: 1,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

// A secret set under a mistyped name, while the name the service uses isn't set.
const MISNAMED_SECRET = {
  ...STORED,
  id: 12,
  name: "linear_key",
  allowed_hosts: ["https://api.linear.app"],
  set: true,
};

const USED_SECRET_NAME = { name: "linear_api_key", set: false };

const VARIABLE = {
  ...STORED,
  id: 21,
  name: "linear_url",
  value: "https://linear.example.com",
  set: true,
};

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

async function run(
  args: string[],
  script: FetchScript = [],
  format: "text" | "json" = "text",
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
    await runCommand(renameValueCommand, { rawArgs: ["--format", format, ...args] });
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

describe("http-service rename-value", () => {
  it("renames a stored secret with PUT, sending only its new name", async () => {
    const result = await run(
      ["Linear", "--secret", "linear_key", "--to", "linear_api_key"],
      [
        jsonResponse([LINEAR]),
        jsonResponse([MISNAMED_SECRET, USED_SECRET_NAME]),
        jsonResponse({ ...MISNAMED_SECRET, name: "linear_api_key" }),
      ],
    );

    expect(result).toEqual({
      stdout: "Renamed the secret linear_key of Linear to linear_api_key.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `PUT ${SERVICES_URL}/3/secret/12`,
      ],
      sent: [{ name: "linear_api_key" }],
    });
  });

  it("renames a stored variable and prints it, never its value, in the JSON format", async () => {
    const result = await run(
      ["Linear", "--variable", "linear_url", "--to", "linear_api_url"],
      [
        jsonResponse([LINEAR]),
        jsonResponse([VARIABLE, { name: "linear_api_url", set: false }]),
        jsonResponse({ ...VARIABLE, name: "linear_api_url" }),
      ],
      "json",
    );

    expect(parseJson(result.stdout, z.unknown(), { source: "stdout" })).toEqual({
      kind: "variable",
      name: "linear_api_url",
      set: true,
      allowed_hosts: null,
      default: "https://api.linear.app",
      url: `${SERVER_URL}/data-studio/services/3/variables/21`,
    });
    expect(result.requests).toEqual([
      `GET ${SERVICES_URL}`,
      `GET ${SERVICES_URL}/3/variable`,
      `PUT ${SERVICES_URL}/3/variable/21`,
    ]);
    expect(result.sent).toEqual([{ name: "linear_api_url" }]);
    expect(result.stdout).not.toContain("https://linear.example.com");
  });

  it("refuses a name that only uses have, with no stored secret to rename", async () => {
    const result = await run(
      ["Linear", "--secret", "linear_api_key", "--to", "linear_key"],
      [jsonResponse([LINEAR]), jsonResponse([MISNAMED_SECRET, USED_SECRET_NAME])],
    );

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}nothing stores the secret linear_api_key of Linear: only uses name it, so it isn't set, and mb http-service set-value sets it\n`,
      exitCode: 2,
      requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/3/secret`],
      sent: [],
    });
  });

  it("refuses a name the service has no secret of, naming the ones it has", async () => {
    const result = await run(
      ["Linear", "--secret", "linear_kye", "--to", "linear_api_key"],
      [jsonResponse([LINEAR]), jsonResponse([MISNAMED_SECRET, USED_SECRET_NAME])],
    );

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}Linear has no secret named linear_kye; its secrets: linear_key, linear_api_key\n`,
      exitCode: 2,
      requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/3/secret`],
      sent: [],
    });
  });

  it.each([
    [["Linear", "--secret", "linear_key"], "give the new name with --to <name>"],
    [
      ["Linear", "--secret", "linear_key", "--to", "linear api key"],
      "--to must start with a letter and hold only letters, digits and underscores",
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
