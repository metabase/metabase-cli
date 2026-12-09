import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
  probeResponse,
  routeMissingResponse,
} from "@metabase/client/testing/fetch-capture";
import { PROBE_PATH } from "@metabase/client/version/probe";
import { createServerProfile } from "@metabase/client/version/profile";

import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../../core/auth/temp-config-home";
import { DEFAULT_MAX_BYTES } from "../../output/types";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

const { default: testCommand } = await import("./test");

const SERVER_URL = "http://mb.example.com";
const TEST_URL = `${SERVER_URL}/api/ee/http-action/test`;
const TRANSLATE_URL = `${SERVER_URL}/api/eid-translation/translate`;
const ENTITY_ID = "-mJAo3dF7QOuWqYl7gmXW";

// A server newer than the CLI knows, so HTTP actions are there whatever the CLI's known range.
const SERVER_MAJOR = Math.max(KNOWN_RANGE.max + 1, 67);
const NEWER_NOTICE = `Metabase v0.${SERVER_MAJOR}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

const ANSWERED_RUN = {
  request: {
    method: "POST",
    url: "https://api.linear.app/graphql",
    headers: { Authorization: "***", "Content-Type": "application/json" },
    body: {
      query: "query Teams($first: Int!) { teams(first: $first) { nodes { id } } }",
      variables: { first: 2 },
    },
    content_type: "application/json",
  },
  response: {
    status: 200,
    headers: { "content-type": "application/json", "x-complexity": "12", via: ["a", "b"] },
    body: { data: { teams: { nodes: [{ id: "t1" }, { id: "t2" }] } } },
    content_type: "application/json",
    truncated: false,
  },
  result: { nodes: [{ id: "t1" }, { id: "t2" }], page: { has_next: false }, cursor: null },
};

const ANSWERED_SUMMARY = [
  "Request: POST https://api.linear.app/graphql",
  "Status: 200",
  "Response headers:",
  "  content-type: application/json",
  "  x-complexity: 12",
  "  via: a, b",
  "Result:",
  "  nodes: 2 items",
  "  page: 1 field",
  "  cursor: null",
  "--json prints the request and response bodies and the whole result.",
  "",
].join("\n");

const REJECTED_RUN = {
  request: { ...ANSWERED_RUN.request },
  response: {
    status: 200,
    headers: { "content-type": "application/json" },
    // JSON that was cut comes as text
    body: '{"errors":[{"message":"Query too comp',
    content_type: "text/plain",
    truncated: true,
  },
  error: {
    message: "Query too complex",
    "error-code": "upstream-rejected",
    "failure-condition": { index: 0, path: "errors" },
  },
};

const UNSENT_RUN = {
  request: {
    method: "GET",
    url: "http://10.0.0.5/health",
    headers: {},
    body: null,
    content_type: null,
  },
  error: { message: "The host may not be reached.", "error-code": "host-not-allowed" },
};

const BIG_NODES = Array.from({ length: 3000 }, (_, index) => ({
  id: `t${index}`,
  name: `Team ${index}`,
}));
const BIG_JSON = { data: { teams: { nodes: BIG_NODES } } };
// a JSON body is cut as its JSON text
const BIG_BODY = JSON.stringify(BIG_JSON);
const BIG_RESULT = { nodes: BIG_NODES, has_next_page: false };
const CUT_REMEDY = "--max-bytes 0 prints all of it";

const OVERSIZED_REJECTED_RUN = {
  request: ANSWERED_RUN.request,
  response: {
    status: 200,
    headers: { "content-type": "application/json", "x-complexity": "12000" },
    body: BIG_JSON,
    content_type: "application/json",
    truncated: false,
  },
  error: REJECTED_RUN.error,
};

const OVERSIZED_ANSWERED_RUN = {
  request: ANSWERED_RUN.request,
  response: { ...ANSWERED_RUN.response, body: BIG_JSON },
  result: BIG_RESULT,
};

const FAILED_ENVELOPE = JSON.stringify({
  ok: false,
  error: {
    category: "failed",
    message: "HTTP action test failed with upstream-rejected",
    exitCode: 1,
  },
});

const PrintedHeads = z.object({
  response: z.object({ body: z.object({ head: z.string() }) }),
});

const PrintedResultHead = PrintedHeads.extend({ result: z.object({ head: z.string() }) });

function cutMarker(bytes: number, head: unknown = expect.any(String)) {
  return { cut: { reason: "max_bytes", bytes, remedy: CUT_REMEDY }, head };
}

const DRAFT_FILE = `name: linearProjects
description: A page of projects
entity_id: IwaI5-PYmhsiVnX69YEH2
type: http_action
http_action:
  service: 912P1K0v8o8pu4tx42FtX
  parameters:
  - slug: first
    type: integer
  request:
    method: POST
    body:
      type: graphql
      query: 'query Projects($first: Int!) { projects(first: $first) { nodes { id } } }'
      variables:
        first: "{{params.first}}"
serdes/meta:
- model: Action
`;

interface CliRun {
  stdout: string;
  stderr: string;
  exitCode: number;
  sent: unknown[];
  urls: string[];
}

function sentBody(body: unknown): unknown {
  return typeof body === "string" ? parseJson(body, z.unknown(), { source: "request" }) : body;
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
    await runCommand(testCommand, { rawArgs: ["--format", format, ...args] });
  } finally {
    vi.restoreAllMocks();
  }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  return {
    stdout,
    stderr,
    exitCode,
    sent: capture.calls.map((call) => sentBody(call.body)),
    urls: capture.calls.map((call) => call.url),
  };
}

function writeFile(name: string, text: string): string {
  const path = join(home.path, name);
  writeFileSync(path, text);
  return path;
}

describe("http-action test", () => {
  it("tests a saved action by id with --params and prints the exchange", async () => {
    const result = await run(["132", "--params", '{"first": 2}'], [jsonResponse(ANSWERED_RUN)]);

    expect(result).toEqual({
      stdout: ANSWERED_SUMMARY,
      stderr: NEWER_NOTICE,
      exitCode: 0,
      sent: [{ action_id: 132, parameters: { first: 2 } }],
      urls: [TEST_URL],
    });
  });

  it("translates an entity ID after `--`, then tests the action it names", async () => {
    const result = await run(
      ["--", ENTITY_ID],
      [
        jsonResponse({ entity_ids: { [ENTITY_ID]: { status: "ok", type: "action", id: 132 } } }),
        jsonResponse(ANSWERED_RUN),
      ],
    );

    expect(result.exitCode).toBe(0);
    expect(result.sent).toEqual([{ entity_ids: { action: [ENTITY_ID] } }, { action_id: 132 }]);
    expect(result.urls).toEqual([TRANSLATE_URL, TEST_URL]);
  });

  it("fails cleanly for an entity ID no action has, without testing anything", async () => {
    const result = await run(
      ["--", ENTITY_ID],
      [jsonResponse({ entity_ids: { [ENTITY_ID]: { status: "not-found", type: "action" } } })],
    );

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe(`${NEWER_NOTICE}no action has the entity ID ${ENTITY_ID}\n`);
    expect(result.urls).toEqual([TRANSLATE_URL]);
  });

  it("tests the draft in an action file with --params-file, sending only its type and definition", async () => {
    const draft = writeFile("linear_projects.yaml", DRAFT_FILE);
    const params = writeFile("params.json", '{"first": 1, "states": ["started", "planned"]}');

    const result = await run(
      ["--file", draft, "--params-file", params],
      [jsonResponse(ANSWERED_RUN)],
    );

    expect(result.exitCode).toBe(0);
    expect(result.sent).toEqual([
      {
        action: {
          type: "http_action",
          http_action: {
            service: "912P1K0v8o8pu4tx42FtX",
            parameters: [{ slug: "first", type: "integer" }],
            request: {
              method: "POST",
              body: {
                type: "graphql",
                query: "query Projects($first: Int!) { projects(first: $first) { nodes { id } } }",
                variables: { first: "{{params.first}}" },
              },
            },
          },
        },
        parameters: { first: 1, states: ["started", "planned"] },
      },
    ]);
  });

  it("prints the whole run in the JSON format", async () => {
    const result = await run(["132"], [jsonResponse(ANSWERED_RUN)], "json");

    expect(parseJson(result.stdout, z.unknown(), { source: "stdout" })).toEqual(ANSWERED_RUN);
    expect(result.exitCode).toBe(0);
  });

  it("prints the error and the failure condition it matched, and exits 1", async () => {
    const result = await run(["132"], [jsonResponse(REJECTED_RUN)]);

    expect(result).toEqual({
      stdout: [
        "Request: POST https://api.linear.app/graphql",
        "Status: 200 (the body was cut short)",
        "Response headers:",
        "  content-type: application/json",
        "Error: upstream-rejected: Query too complex",
        "Failure condition: failure_when[0], path errors",
        "--json prints the request and response bodies and the whole result.",
        "",
      ].join("\n"),
      stderr: `${NEWER_NOTICE}HTTP action test failed with upstream-rejected\n`,
      exitCode: 1,
      sent: [{ action_id: 132 }],
      urls: [TEST_URL],
    });
  });

  it("says no response arrived for a request that never reached the service", async () => {
    const result = await run(["132"], [jsonResponse(UNSENT_RUN)]);

    expect(result.stdout).toBe(
      [
        "Request: GET http://10.0.0.5/health",
        "Status: no response arrived",
        "Error: host-not-allowed: The host may not be reached.",
        "--json prints the request and response bodies and the whole result.",
        "",
      ].join("\n"),
    );
    expect(result.exitCode).toBe(1);
  });

  it("reports a non-admin's 403 as a clean error", async () => {
    const result = await run(
      ["132"],
      [jsonResponse("You don't have permissions to do that.", 403)],
    );

    expect(result.stdout).toBe("");
    expect(result.stderr).toBe(
      `${NEWER_NOTICE}The request was refused (403): the signed-in user is not allowed to do this.\n(rerun with MB_VERBOSE=1 for details)\n`,
    );
    expect(result.exitCode).toBe(1);
  });

  it("reports a refused draft with the paths the server names", async () => {
    const draft = writeFile("linear_projects.yaml", DRAFT_FILE);

    const result = await run(
      ["--file", draft],
      [
        jsonResponse(
          {
            message:
              "The HTTP action is invalid: http_action.service: The service of this HTTP action is missing.",
            errors: { "http_action.service": "The service of this HTTP action is missing." },
          },
          400,
        ),
      ],
    );

    expect(result.stdout).toBe("");
    expect(result.stderr).toBe(
      `${NEWER_NOTICE}The HTTP action is invalid: http_action.service: The service of this HTTP action is missing.\n(rerun with MB_VERBOSE=1 for details)\n`,
    );
    expect(result.exitCode).toBe(1);
  });

  it("explains a server without HTTP actions as the version it needs", async () => {
    const before = probeAt(66, { "data-apps": true });
    await seedProbedProfile("default", before, { url: SERVER_URL, apiKey: "secret-key" });

    const result = await run(
      ["132"],
      [routeMissingResponse(), probeResponse(createServerProfile(before))],
    );

    expect(result.urls).toEqual([TEST_URL, `${SERVER_URL}${PROBE_PATH}`]);
    expect(result.stderr).toBe(
      [
        "This operation requires Metabase v67+ (this server is v0.66.0). Upgrade Metabase to use it.",
        "Or install an `@metabase/cli` release that targets this server.",
        "(rerun with MB_VERBOSE=1 for details)",
        "",
      ].join("\n"),
    );
    expect(result.exitCode).toBe(2);
  });

  it.each([
    [["132", "--file", "a.yaml"], "a saved action cannot be combined with --file"],
    [[], "give a saved action's id or entity ID, or --file with an action file"],
    [
      ["132", "--params", "{}", "--params-file", "p.json"],
      "--params cannot be combined with --params-file",
    ],
    [["132", "--params-file", "missing.json"], "--params-file not found: missing.json"],
    [["--file", "missing.yaml"], "--file not found: missing.yaml"],
  ])("refuses %j before calling the server", async (args, message) => {
    const result = await run(args);

    expect(result.stderr).toBe(`${message}\n`);
    expect(result.exitCode).toBe(2);
    expect(result.urls).toEqual([]);
  });

  it("refuses an action file that holds no HTTP action", async () => {
    const draft = writeFile("query.yaml", "name: q\ntype: query\n");

    const result = await run(["--file", draft]);

    expect(result.stderr).toBe(
      [
        `${draft}: value did not match expected schema`,
        '  /type: Invalid input: expected "http_action"',
        "(rerun with MB_VERBOSE=1 for details)",
        "",
      ].join("\n"),
    );
    expect(result.exitCode).toBe(1);
    expect(result.urls).toEqual([]);
  });

  describe("over --max-bytes", () => {
    it("cuts the response body to a marked prefix, keeping the status, the headers and the error", async () => {
      const result = await run(["132"], [jsonResponse(OVERSIZED_REJECTED_RUN)], "json");

      expect(parseJson(result.stdout, z.unknown(), { source: "stdout" })).toEqual({
        ...OVERSIZED_REJECTED_RUN,
        response: { ...OVERSIZED_REJECTED_RUN.response, body: cutMarker(BIG_BODY.length) },
      });
      const { head } = parseJson(result.stdout, PrintedHeads, { source: "stdout" }).response.body;
      expect(head.length).toBeGreaterThan(0);
      expect(BIG_BODY.startsWith(head)).toBe(true);
      expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(DEFAULT_MAX_BYTES);
      expect(result.stderr).toBe(
        `${NEWER_NOTICE}cut response.body (${BIG_BODY.length} bytes) to fit --max-bytes ${DEFAULT_MAX_BYTES}; ${CUT_REMEDY}\n${FAILED_ENVELOPE}\n`,
      );
      expect(result.exitCode).toBe(1);
    });

    it("cuts the result after the response body, gives both the same share, and keeps a request body that fits", async () => {
      const resultText = JSON.stringify(BIG_RESULT);
      const resultBytes = resultText.length;

      const result = await run(["132"], [jsonResponse(OVERSIZED_ANSWERED_RUN)], "json");

      expect(parseJson(result.stdout, z.unknown(), { source: "stdout" })).toEqual({
        request: OVERSIZED_ANSWERED_RUN.request,
        response: { ...OVERSIZED_ANSWERED_RUN.response, body: cutMarker(BIG_BODY.length) },
        result: cutMarker(resultBytes),
      });
      const printed = parseJson(result.stdout, PrintedResultHead, { source: "stdout" });
      const bodyHead = printed.response.body.head;
      expect(bodyHead.length).toBeGreaterThan(0);
      expect(BIG_BODY.startsWith(bodyHead)).toBe(true);
      expect(resultText.startsWith(printed.result.head)).toBe(true);
      expect(printed.result.head.length).toBe(bodyHead.length);
      expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(DEFAULT_MAX_BYTES);
      expect(result.stderr).toBe(
        `${NEWER_NOTICE}cut response.body (${BIG_BODY.length} bytes), result (${resultBytes} bytes) to fit --max-bytes ${DEFAULT_MAX_BYTES}; ${CUT_REMEDY}\n`,
      );
      expect(result.exitCode).toBe(0);
    });

    it("keeps whole a response body shorter than the share each cut part gets", async () => {
      const resultText = JSON.stringify(BIG_RESULT);
      const answered = { ...ANSWERED_RUN, result: BIG_RESULT };

      const result = await run(["132"], [jsonResponse(answered)], "json");

      expect(parseJson(result.stdout, z.unknown(), { source: "stdout" })).toEqual({
        ...answered,
        result: cutMarker(resultText.length),
      });
      expect(result.stderr).toBe(
        `${NEWER_NOTICE}cut result (${resultText.length} bytes) to fit --max-bytes ${DEFAULT_MAX_BYTES}; ${CUT_REMEDY}\n`,
      );
    });

    it("prints the status, the headers and the error even when nothing else fits", async () => {
      const result = await run(
        ["132", "--max-bytes", "200"],
        [jsonResponse(OVERSIZED_REJECTED_RUN)],
        "json",
      );

      expect(parseJson(result.stdout, z.unknown(), { source: "stdout" })).toEqual({
        request: {
          ...OVERSIZED_REJECTED_RUN.request,
          body: cutMarker(JSON.stringify(OVERSIZED_REJECTED_RUN.request.body).length, ""),
        },
        response: { ...OVERSIZED_REJECTED_RUN.response, body: cutMarker(BIG_BODY.length, "") },
        error: OVERSIZED_REJECTED_RUN.error,
      });
      expect(result.exitCode).toBe(1);
    });

    it("prints everything with --max-bytes 0", async () => {
      const result = await run(
        ["132", "--max-bytes", "0"],
        [jsonResponse(OVERSIZED_ANSWERED_RUN)],
        "json",
      );

      expect(parseJson(result.stdout, z.unknown(), { source: "stdout" })).toEqual(
        OVERSIZED_ANSWERED_RUN,
      );
      expect(result.stderr).toBe(NEWER_NOTICE);
      expect(result.exitCode).toBe(0);
    });
  });
});
