import { Readable } from "node:stream";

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

const { default: deleteValueCommand } = await import("./delete-value");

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
  secrets: null,
  variables: null,
  request: { url: "{{variables.linear_api_url}}/graphql" },
  action_count: 2,
  status: "ok",
  status_reasons: [],
  can_write: false,
};

const STORED = {
  service_entity_id: LINEAR_ID,
  creator_id: 1,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  set: true,
};

const SECRET = {
  ...STORED,
  id: 11,
  name: "linear_api_key",
  allowed_hosts: ["https://api.linear.app"],
};

const VARIABLE = { ...STORED, id: 21, name: "linear_api_url", value: "https://linear.example.com" };

interface CliRun {
  stdout: string;
  stderr: string;
  exitCode: number;
  requests: string[];
}

// The confirmation reads only whether stdin is a terminal; this one never is.
interface MockStdin {
  isTTY: boolean;
  pause: () => void;
  unref: () => void;
  [Symbol.asyncIterator]: () => AsyncIterator<string>;
}

const noop = (): void => {};

const NOT_A_TERMINAL: MockStdin = {
  isTTY: false,
  pause: noop,
  unref: noop,
  [Symbol.asyncIterator]() {
    return Readable.from([])[Symbol.asyncIterator]();
  },
};

const originalStdin = process.stdin;

function setStdin(replacement: MockStdin | NodeJS.ReadStream): void {
  Object.defineProperty(process, "stdin", {
    value: replacement,
    configurable: true,
    writable: true,
  });
}

function noContent(): Response {
  return new Response(null, { status: 204 });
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
  setStdin(originalStdin);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  home.cleanup();
  process.exitCode = previousExitCode;
});

async function run(
  args: string[],
  script: FetchScript,
  format: "text" | "json" = "text",
): Promise<CliRun> {
  const capture = captureFetch(script);
  vi.stubGlobal("fetch", capture.fetch);
  setStdin(NOT_A_TERMINAL);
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
    await runCommand(deleteValueCommand, { rawArgs: ["--format", format, ...args] });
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

describe("http-service delete-value", () => {
  it("deletes a stored secret by its id once --yes confirms it", async () => {
    const result = await run(
      ["Linear", "--secret", "linear_api_key", "--yes"],
      [jsonResponse([LINEAR]), jsonResponse([SECRET]), noContent()],
    );

    expect(result).toEqual({
      stdout: "Deleted the secret linear_api_key of Linear.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      requests: [
        `GET ${SERVICES_URL}`,
        `GET ${SERVICES_URL}/3/secret`,
        `DELETE ${SERVICES_URL}/3/secret/11`,
      ],
    });
  });

  it("deletes a stored variable and prints the outcome in the JSON format", async () => {
    const result = await run(
      ["Linear", "--variable", "linear_api_url", "--yes"],
      [jsonResponse([LINEAR]), jsonResponse([VARIABLE]), noContent()],
      "json",
    );

    expect(parseJson(result.stdout, z.unknown(), { source: "stdout" })).toEqual({
      id: 21,
      deleted: true,
      aborted: false,
    });
    expect(result.requests).toEqual([
      `GET ${SERVICES_URL}`,
      `GET ${SERVICES_URL}/3/variable`,
      `DELETE ${SERVICES_URL}/3/variable/21`,
    ]);
  });

  it("refuses without --yes off a terminal, naming what it would delete, and deletes nothing", async () => {
    const result = await run(
      ["Linear", "--secret", "linear_api_key"],
      [jsonResponse([LINEAR]), jsonResponse([SECRET])],
    );

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}refusing to delete the secret linear_api_key of Linear without confirmation — pass --yes to proceed non-interactively\n`,
      exitCode: 2,
      requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/3/secret`],
    });
  });

  it("refuses a name that only uses have, with no stored variable to delete", async () => {
    const result = await run(
      ["Linear", "--variable", "linear_api_url", "--yes"],
      [jsonResponse([LINEAR]), jsonResponse([{ name: "linear_api_url", set: false }])],
    );

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}nothing stores the variable linear_api_url of Linear: only uses name it, so it isn't set, and mb http-service set-value sets it\n`,
      exitCode: 2,
      requests: [`GET ${SERVICES_URL}`, `GET ${SERVICES_URL}/3/variable`],
    });
  });
});
