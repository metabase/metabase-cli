import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConfigError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
  probeResponse,
} from "@metabase/client/testing/fetch-capture";
import { FEATURE_RULES } from "@metabase/client/version/features";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { createServerProfile } from "@metabase/client/version/profile";

import {
  probeAt,
  type SeedTarget,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../core/auth/temp-config-home";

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

  it("reads a table apart from the other items", () => {
    expect(parseOpenTarget("table", "7")).toEqual({ kind: "table", id: 7 });
  });

  it("reads a collection by its id", () => {
    expect(parseOpenTarget("collection", "12")).toEqual({ kind: "collection", ref: 12 });
  });

  it.each(["root", "trash"] as const)("reads the %s collection by name", (name) => {
    expect(parseOpenTarget("collection", name)).toEqual({ kind: "collection", ref: name });
  });

  it("refuses an unknown type, listing the types", () => {
    expect(refusal("widget", "1")).toBe(
      'invalid type: "widget" (expected one of: card, dashboard, collection, document, db, database, table, transform, transform-job)',
    );
  });

  it("refuses a type without an id, naming the usage", () => {
    expect(refusal("dashboard", undefined)).toBe(
      "missing argument: <id> (usage: mb open dashboard <id>)",
    );
  });

  it("refuses an id that is not an integer", () => {
    expect(refusal("dashboard", "abc")).toBe('invalid id: "abc" (expected integer)');
  });

  it("refuses a collection's entity id, naming the names it takes", () => {
    expect(refusal("collection", "voo1If9y8Sld0lXej6xl0")).toBe(
      'invalid id: "voo1If9y8Sld0lXej6xl0" (expected integer, "root" or "trash")',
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

describe("open command: launching a browser", () => {
  const dashboardUrl = "https://mb.example.com/metabase/dashboard/12";

  beforeEach(() => {
    process.env["MB_URL"] = "https://mb.example.com/metabase/";
  });

  it("launches the browser on a terminal when neither --browser nor --no-browser is given", async () => {
    expect(await run(["dashboard", "12"], ON_A_TERMINAL)).toEqual({
      stdout: `${dashboardUrl}\n`,
      stderr: "",
      exitCode: 0,
      launched: [dashboardUrl],
    });
  });

  it("prints the URL and launches nothing off a terminal when neither is given", async () => {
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

  it("launches the browser off a terminal under --browser and reports it opened", async () => {
    const result = await run(["dashboard", "12", "--browser", "--json"], OFF_A_TERMINAL);
    expect({ ...result, stdout: parseJson(result.stdout, OpenResult) }).toEqual({
      stdout: { url: dashboardUrl, opened: true },
      stderr: "",
      exitCode: 0,
      launched: [dashboardUrl],
    });
  });

  it("warns, reports it did not open and exits 0 when no browser can be launched", async () => {
    browser.available = false;
    const result = await run(["dashboard", "12", "--browser", "--json"], OFF_A_TERMINAL);
    expect({ ...result, stdout: parseJson(result.stdout, OpenResult) }).toEqual({
      stdout: { url: dashboardUrl, opened: false },
      stderr: `Could not open a browser; open ${dashboardUrl} yourself.\n`,
      exitCode: 0,
      launched: [dashboardUrl],
    });
  });
});

interface TableOpen {
  url: string;
  stderr: string;
  requests: string[];
}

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
  beforeEach(() => {
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
  });

  async function openTable(script: FetchScript): Promise<TableOpen> {
    const capture = captureFetch(script);
    vi.stubGlobal("fetch", capture.fetch);
    const result = await run(["table", "7", "--json"], OFF_A_TERMINAL);
    const { url } = parseJson(result.stdout, OpenResult);
    return { url, stderr: result.stderr, requests: capture.calls.map((call) => call.url) };
  }

  it("links a table by its id alone, sending no request, when the cached probe has tablePageById", async () => {
    await seedProbedProfile("default", probeAt(FEATURE_RULES.tablePageById.since), PROFILE_TARGET);
    expect(await openTable([])).toEqual({
      url: "https://m.example.com/table/7",
      stderr: "",
      requests: [],
    });
  });

  it("reads the table's database with one request when the cached probe lacks tablePageById", async () => {
    await seedProbedProfile(
      "default",
      probeAt(FEATURE_RULES.tablePageById.since - 1),
      PROFILE_TARGET,
    );
    expect(await openTable([jsonResponse(ORDERS_TABLE)])).toEqual({
      url: "https://m.example.com/question#?db=3&table=7",
      stderr: "",
      requests: ["https://m.example.com/api/table/7"],
    });
  });

  it("probes the server, then reads the table's database, when no probe of it is cached", async () => {
    process.env["MB_URL"] = "https://mb.example.com/metabase";
    process.env["MB_API_KEY"] = "secret-key";
    const server = createServerProfile(probeAt(KNOWN_RANGE.max));
    expect(await openTable([probeResponse(server), jsonResponse(ORDERS_TABLE)])).toEqual({
      url: "https://mb.example.com/metabase/question#?db=3&table=7",
      stderr: "",
      requests: [
        "https://mb.example.com/metabase/api/session/properties",
        "https://mb.example.com/metabase/api/table/7",
      ],
    });
  });
});
