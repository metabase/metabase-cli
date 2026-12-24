import { runCommand } from "citty";
import * as fc from "fast-check";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";

import type { CardType } from "@metabase/client/domain/card";
import { ConfigError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
  probeResponse,
} from "@metabase/client/testing/fetch-capture";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { createServerProfile } from "@metabase/client/version/profile";

import { writeProfile } from "../core/auth/storage";
import {
  probeAt,
  type SeedTarget,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../core/auth/temp-config-home";
import { OpenType } from "../core/open-target";

interface BrowserStub {
  launched: string[];
  available: boolean;
}

const browser = vi.hoisted((): BrowserStub => ({ launched: [], available: true }));

// A real launch would open a window on the machine running the tests.
vi.mock("../runtime/process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../runtime/process")>();
  return {
    ...actual,
    openBrowser: async (url: string): Promise<boolean> => {
      browser.launched.push(url);
      return browser.available;
    },
  };
});

const { default: openCommand, OpenResult, parseOpenTarget } = await import("./open");

const TYPES_MESSAGE =
  "expected one of: card, dashboard, collection, document, database, table, transform, transform-job";
const HUGE_ID = "99999999999999999999999";

function refusal(type: string | undefined, id: string | undefined): string {
  try {
    parseOpenTarget(type, id);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.message;
    }
    throw error;
  }
  throw new Error("expected a ConfigError");
}

describe("parseOpenTarget", () => {
  it("reads no type as the home page", () => {
    expect(parseOpenTarget(undefined, undefined)).toEqual({ kind: "home" });
  });

  it("reads a type and an id as that item", () => {
    expect(parseOpenTarget("dashboard", "12")).toEqual({ kind: "item", type: "dashboard", id: 12 });
  });

  it("reads a collection by its id like any other item", () => {
    expect(parseOpenTarget("collection", "12")).toEqual({
      kind: "item",
      type: "collection",
      id: 12,
    });
  });

  it("reads a card apart from the other items", () => {
    expect(parseOpenTarget("card", "3")).toEqual({ kind: "card", id: 3 });
  });

  it("reads a table apart from the other items", () => {
    expect(parseOpenTarget("table", "7")).toEqual({ kind: "table", id: 7 });
  });

  it("refuses db, which is not a type", () => {
    expect(refusal("db", "1")).toBe(`invalid type: "db" (${TYPES_MESSAGE})`);
  });

  it("refuses an id that is not an integer", () => {
    expect(refusal("dashboard", "abc")).toBe('invalid id: "abc" (expected integer)');
  });

  it("refuses a collection named rather than numbered", () => {
    expect(refusal("collection", "root")).toBe('invalid id: "root" (expected integer)');
  });

  it("property: every positive safe integer id parses to itself, whatever the type", () => {
    const id = fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER });
    fc.assert(
      fc.property(fc.constantFrom(...OpenType.options), id, (type, value) => {
        const target = parseOpenTarget(type, String(value));
        assert(target.kind !== "home", "a type with an id parses to the item it names");
        expect(target.id).toBe(value);
      }),
    );
  });
});

interface Terminal {
  stdoutIsTty: boolean;
}

interface OpenRun {
  stdout: string;
  stderr: string;
  exitCode: number;
  launched: string[];
}

const ON_A_TERMINAL: Terminal = { stdoutIsTty: true };
const OFF_A_TERMINAL: Terminal = { stdoutIsTty: false };

const previousExitCode = process.exitCode;
const previousIsTty = process.stdout.isTTY;
let home: TempConfigHome;

beforeEach(() => {
  home = setupTempConfigHome();
  for (const name of ["URL", "API_KEY", "PROFILE"]) {
    delete process.env[`MB_${name}`];
    delete process.env[`METABASE_${name}`];
  }
  process.env["MB_CLI_DISABLE_KEYRING"] = "1";
  browser.launched = [];
  browser.available = true;
  process.exitCode = undefined;
});

afterEach(() => {
  vi.unstubAllGlobals();
  process.stdout.isTTY = previousIsTty;
  process.exitCode = previousExitCode;
  home.cleanup();
});

async function run(rawArgs: string[], terminal: Terminal): Promise<OpenRun> {
  let stdout = "";
  let stderr = "";
  process.stdout.isTTY = terminal.stdoutIsTty;
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  try {
    await runCommand(openCommand, { rawArgs });
  } finally {
    vi.restoreAllMocks();
  }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  return { stdout, stderr, exitCode, launched: browser.launched };
}

describe("open command: printing and launching", () => {
  const dashboardUrl = "https://mb.example.com/metabase/dashboard/12";

  beforeEach(() => {
    process.env["MB_URL"] = "https://mb.example.com/metabase/";
  });

  it("launches the browser on a terminal and still prints the URL", async () => {
    expect(await run(["dashboard", "12"], ON_A_TERMINAL)).toEqual({
      stdout: `${dashboardUrl}\n`,
      stderr: "",
      exitCode: 0,
      launched: [dashboardUrl],
    });
  });

  it("prints the URL and launches nothing off a terminal", async () => {
    expect(await run(["dashboard", "12", "--format", "text"], OFF_A_TERMINAL)).toEqual({
      stdout: `${dashboardUrl}\n`,
      stderr: "",
      exitCode: 0,
      launched: [],
    });
  });

  it("launches nothing on a terminal under --no-browser", async () => {
    expect(await run(["dashboard", "12", "--no-browser"], ON_A_TERMINAL)).toEqual({
      stdout: `${dashboardUrl}\n`,
      stderr: "",
      exitCode: 0,
      launched: [],
    });
  });

  it("launches nothing off a terminal under --browser, which cannot force a launch", async () => {
    expect(await run(["dashboard", "12", "--browser", "--format", "text"], OFF_A_TERMINAL)).toEqual(
      {
        stdout: `${dashboardUrl}\n`,
        stderr: "",
        exitCode: 0,
        launched: [],
      },
    );
  });

  it("prints exactly the URL as JSON under --json", async () => {
    expect(await run(["dashboard", "12", "--json"], OFF_A_TERMINAL)).toEqual({
      stdout: `{"url":"${dashboardUrl}"}\n`,
      stderr: "",
      exitCode: 0,
      launched: [],
    });
  });

  it("warns, prints the URL and exits 0 when no browser can be launched", async () => {
    browser.available = false;
    expect(await run(["dashboard", "12"], ON_A_TERMINAL)).toEqual({
      stdout: `${dashboardUrl}\n`,
      stderr: `Could not open a browser; open ${dashboardUrl} yourself.\n`,
      exitCode: 0,
      launched: [dashboardUrl],
    });
  });

  it("links below the path of a URL that carries a query, leaving the query out", async () => {
    process.env["MB_URL"] = "https://mb.example.com/metabase/?token=abc";
    expect(await run(["dashboard", "12", "--format", "text"], OFF_A_TERMINAL)).toEqual({
      stdout: `${dashboardUrl}\n`,
      stderr: "",
      exitCode: 0,
      launched: [],
    });
  });

  it("links the home page with no type", async () => {
    expect(await run(["--format", "text"], OFF_A_TERMINAL)).toEqual({
      stdout: "https://mb.example.com/metabase/\n",
      stderr: "",
      exitCode: 0,
      launched: [],
    });
  });

  it("links a database's page by its id", async () => {
    expect(await run(["database", "2", "--format", "text"], OFF_A_TERMINAL)).toEqual({
      stdout: "https://mb.example.com/metabase/browse/databases/2\n",
      stderr: "",
      exitCode: 0,
      launched: [],
    });
  });
});

describe("open command: a URL that carries a user and a password", () => {
  const configured = "https://reader:hunter2@mb.example.com/metabase/";
  const shown = "https://mb.example.com/metabase/dashboard/12";
  const launched = "https://reader:hunter2@mb.example.com/metabase/dashboard/12";

  it("prints the link without them, and opens the browser at the URL as given", async () => {
    process.env["MB_URL"] = configured;
    expect(await run(["dashboard", "12"], ON_A_TERMINAL)).toEqual({
      stdout: `${shown}\n`,
      stderr: "",
      exitCode: 0,
      launched: [launched],
    });
  });

  it("prints the link without them as JSON", async () => {
    expect(await run(["dashboard", "12", "--url", configured, "--json"], OFF_A_TERMINAL)).toEqual({
      stdout: `{"url":"${shown}"}\n`,
      stderr: "",
      exitCode: 0,
      launched: [],
    });
  });

  it("names the link without them when no browser can be launched", async () => {
    process.env["MB_URL"] = configured;
    browser.available = false;
    expect(await run(["dashboard", "12"], ON_A_TERMINAL)).toEqual({
      stdout: `${shown}\n`,
      stderr: `Could not open a browser; open ${shown} yourself.\n`,
      exitCode: 0,
      launched: [launched],
    });
  });

  // A password holding an unencoded `/`, `?` or `#` ends the host early, so the URL parser reads
  // the user as the host and the password's start as its port, and refuses a start that isn't digits.
  it.each([
    "https://reader:1234/ab@mb.example.com",
    "https://reader:1234?ab@mb.example.com",
    "https://reader:1234#ab@mb.example.com",
    "https://reader:pa/ss@mb.example.com",
    "https://reader:pa?ss@mb.example.com",
    "https://reader:pa#ss@mb.example.com",
  ])("exits 2 on %s, whose @ follows its host, printing and launching nothing", async (url) => {
    process.env["MB_URL"] = url;
    expect(await run(["dashboard", "12"], ON_A_TERMINAL)).toEqual({
      stdout: "",
      stderr:
        "the Metabase URL is not a valid URL: an `@` follows its host, as when a password holds an unencoded `/`, `?` or `#`.\n",
      exitCode: 2,
      launched: [],
    });
  });
});

describe("open command: refusing what it cannot link", () => {
  beforeEach(() => {
    process.env["MB_URL"] = "https://mb.example.com";
  });

  it("exits 2 on an unknown type, launching nothing", async () => {
    expect(await run(["widget", "1", "--format", "text"], ON_A_TERMINAL)).toEqual({
      stdout: "",
      stderr: `invalid type: "widget" (${TYPES_MESSAGE})\n`,
      exitCode: 2,
      launched: [],
    });
  });

  it("exits 2 on a type without an id, launching nothing", async () => {
    expect(await run(["dashboard", "--json"], OFF_A_TERMINAL)).toEqual({
      stdout: "",
      stderr:
        '{"ok":false,"error":{"category":"config","code":"usage.missing-argument","message":"missing argument: <id> (usage: mb open dashboard <id>)","remedies":[],"exitCode":2}}\n',
      exitCode: 2,
      launched: [],
    });
  });

  it("exits 2 on an id past the largest safe integer, launching nothing", async () => {
    expect(await run(["dashboard", HUGE_ID, "--format", "text"], ON_A_TERMINAL)).toEqual({
      stdout: "",
      stderr: `invalid id: "${HUGE_ID}" (larger than 9007199254740991)\n`,
      exitCode: 2,
      launched: [],
    });
  });

  it("exits 2 on an id of 0, launching nothing", async () => {
    expect(await run(["dashboard", "0", "--format", "text"], ON_A_TERMINAL)).toEqual({
      stdout: "",
      stderr: "invalid id: 0 (must be ≥ 1)\n",
      exitCode: 2,
      launched: [],
    });
  });
});

describe("open command: a named profile", () => {
  it("links to the URL stored in the profile -p names", async () => {
    await writeProfile({ url: "https://staging.example.com/", apiKey: "staging-key" }, "staging");
    expect(
      await run(["dashboard", "12", "-p", "staging", "--format", "text"], OFF_A_TERMINAL),
    ).toEqual({
      stdout: "https://staging.example.com/dashboard/12\n",
      stderr: "",
      exitCode: 0,
      launched: [],
    });
  });
});

interface ReadOpen {
  url: string;
  stderr: string;
  requests: string[];
}

async function openRead(args: string[], script: FetchScript): Promise<ReadOpen> {
  const capture = captureFetch(script);
  vi.stubGlobal("fetch", capture.fetch);
  const result = await run([...args, "--json"], OFF_A_TERMINAL);
  const { url } = parseJson(result.stdout, OpenResult);
  return { url, stderr: result.stderr, requests: capture.calls.map((call) => call.url) };
}

function cardOfType(type: CardType): unknown {
  return {
    id: 3,
    name: "Orders",
    type,
    display: "table",
    description: null,
    archived: false,
    query_type: "query",
    database_id: 1,
    table_id: null,
    collection_id: null,
    entity_id: null,
    creator_id: 1,
    dataset_query: {},
    visualization_settings: {},
    collection_position: null,
    parameters: [],
    result_metadata: null,
  };
}

describe("open command: a card", () => {
  beforeEach(() => {
    process.env["MB_URL"] = "https://mb.example.com/metabase";
    process.env["MB_API_KEY"] = "secret-key";
  });

  it.each([
    ["question", "/question/3"],
    ["model", "/model/3"],
    ["metric", "/metric/3"],
  ] as const)("reads the card and links a %s to %s", async (type, path) => {
    expect(await openRead(["card", "3"], [jsonResponse(cardOfType(type))])).toEqual({
      url: `https://mb.example.com/metabase${path}`,
      stderr: "",
      requests: ["https://mb.example.com/metabase/api/card/3"],
    });
  });

  it("exits 1 and prints no link when the card cannot be read", async () => {
    vi.stubGlobal("fetch", captureFetch([jsonResponse("Not found.", 404)]).fetch);
    expect(await run(["card", "3", "--format", "text"], ON_A_TERMINAL)).toEqual({
      stdout: "",
      stderr: "Not found: GET /metabase/api/card/3.\n(rerun with MB_VERBOSE=1 for details)\n",
      exitCode: 1,
      launched: [],
    });
  });
});

// A table as the server answers it, readable both with and without `tableVisibilityType`.
const ORDERS_TABLE = {
  id: 7,
  name: "ORDERS",
  display_name: "Orders",
  description: null,
  caveats: null,
  db_id: 3,
  schema: "PUBLIC",
  entity_type: "entity/TransactionTable",
  data_layer: "internal",
  estimated_row_count: null,
  active: true,
  visibility_type: null,
};

const PROFILE_TARGET: SeedTarget = { url: "https://m.example.com", apiKey: "secret-key" };

describe("open command: a table", () => {
  it.each([KNOWN_RANGE.min, KNOWN_RANGE.max])(
    "reads the table's database and links its ad-hoc question on a server of major %i",
    async (major) => {
      await seedProbedProfile("default", probeAt(major), PROFILE_TARGET);
      expect(await openRead(["table", "7"], [jsonResponse(ORDERS_TABLE)])).toEqual({
        url: "https://m.example.com/question#?db=3&table=7",
        stderr: "",
        requests: ["https://m.example.com/api/table/7"],
      });
    },
  );

  it("probes the server, then reads the table's database, when no probe of it is cached", async () => {
    process.env["MB_URL"] = "https://mb.example.com/metabase";
    process.env["MB_API_KEY"] = "secret-key";
    const server = createServerProfile(probeAt(KNOWN_RANGE.max));
    expect(
      await openRead(["table", "7"], [probeResponse(server), jsonResponse(ORDERS_TABLE)]),
    ).toEqual({
      url: "https://mb.example.com/metabase/question#?db=3&table=7",
      stderr: "",
      requests: [
        "https://mb.example.com/metabase/api/session/properties",
        "https://mb.example.com/metabase/api/table/7",
      ],
    });
  });
});
