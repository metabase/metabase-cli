import { PassThrough } from "node:stream";

import { TextPrompt } from "@clack/core";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  AbortError,
  ConfigError,
  type ErrorCategory,
  NetworkError,
  ResponseShapeError,
  UnknownError,
  ValidationError,
} from "@metabase/client/errors";
import { HttpError } from "@metabase/client/http/errors";
import { parseJson } from "@metabase/client/json";
import { CapabilityError } from "@metabase/client/version/capability-error";
import { createServerProfile } from "@metabase/client/version/profile";
import { checkFeatures, unroutedFeature } from "@metabase/client/version/requirement-check";
import { ProfileRefreshedError } from "../core/profile-refreshed-error";
import { exitCodeFor, reportError } from "./error";

interface CapturedStreams {
  stderr: string;
}

let streams: CapturedStreams;
const originalExitCode = process.exitCode;
const originalVerbose = process.env["MB_VERBOSE"];

beforeEach(() => {
  streams = { stderr: "" };
  process.stderr.isTTY = false;
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    streams.stderr += String(chunk);
    return true;
  });
  process.exitCode = 0;
  delete process.env["MB_VERBOSE"];
  delete process.env["METABASE_VERBOSE"];
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = originalExitCode;
  if (originalVerbose === undefined) {
    delete process.env["MB_VERBOSE"];
  } else {
    process.env["MB_VERBOSE"] = originalVerbose;
  }
});

const CTRL_C_BYTE = 0x03;

// clack's cancel value is a module-private `Symbol("clack:cancel")`, so the only way to obtain a
// genuine one is to drive a real prompt to cancellation.
async function realClackCancelValue(): Promise<symbol> {
  const input = new PassThrough();
  const prompt = new TextPrompt({ input, output: new PassThrough(), render: () => "" });
  const pending = prompt.prompt();
  input.write(Buffer.from([CTRL_C_BYTE]));
  const value = await pending;
  assert(typeof value === "symbol", "expected clack to resolve with its cancel symbol");
  return value;
}

const CATEGORIES: ReadonlyArray<ErrorCategory> = [
  "network",
  "http",
  "validation",
  "response-shape",
  "timeout",
  "config",
  "capability",
  "partial-write",
  "abort",
  "internal",
  "failed",
  "unknown",
];

// Typed as a total record so a category added to the taxonomy fails to compile here as well as
// in the switch it pins.
const EXPECTED_EXIT_CODES: Record<ErrorCategory, number> = {
  network: 1,
  http: 1,
  validation: 1,
  "response-shape": 1,
  timeout: 1,
  config: 2,
  capability: 2,
  "partial-write": 1,
  abort: 130,
  internal: 1,
  failed: 1,
  unknown: 1,
};

describe("exitCodeFor", () => {
  it("maps every category in the error taxonomy to its exit code", () => {
    const actual = Object.fromEntries(
      CATEGORIES.map((category) => [category, exitCodeFor(category)]),
    );
    expect(actual).toEqual(EXPECTED_EXIT_CODES);
  });
});

describe("reportError", () => {
  it("writes the user message to stderr and sets exit code 2 for ConfigError", () => {
    reportError(new ConfigError("missing TTY"));
    expect(streams.stderr).toBe("missing TTY\n");
    expect(process.exitCode).toBe(2);
  });

  it("sets exit code 130 for AbortError", () => {
    reportError(new AbortError());
    expect(streams.stderr).toBe("aborted\n");
    expect(process.exitCode).toBe(130);
  });

  it("maps a raw clack cancel value to the abort category and exit code 130", async () => {
    reportError(await realClackCancelValue(), "json");
    const expected =
      JSON.stringify({
        ok: false,
        error: {
          category: "abort",
          code: "interrupted",
          message: "aborted",
          remedies: [],
          exitCode: 130,
        },
      }) + "\n";
    expect(streams.stderr).toBe(expected);
    expect(process.exitCode).toBe(130);
  });

  it("sets exit code 1 for UnknownError wrapping a generic Error", () => {
    reportError(new Error("kaboom"));
    expect(streams.stderr).toBe("kaboom\n(rerun with MB_VERBOSE=1 for details)\n");
    expect(process.exitCode).toBe(1);
  });

  it("appends the verbose breadcrumb (not the detail) when MB_VERBOSE is unset and detail exists", () => {
    reportError(new UnknownError({ originalMessage: "boom", stack: "trace" }));
    expect(streams.stderr).toBe("boom\n(rerun with MB_VERBOSE=1 for details)\n");
  });

  it("appends developerDetail JSON when MB_VERBOSE=1 and the error carries detail", () => {
    process.env["MB_VERBOSE"] = "1";
    reportError(new UnknownError({ originalMessage: "boom", stack: "trace" }));
    expect(streams.stderr).toBe(
      "boom\n" + JSON.stringify({ originalMessage: "boom", stack: "trace" }) + "\n",
    );
  });

  it("escapes the developerDetail JSON, which still parses to the detail it held", () => {
    process.env["MB_VERBOSE"] = "1";
    const detail = { originalMessage: "boom", stack: "a\u202erev ##[warning]x" };
    reportError(new UnknownError(detail));
    const json = '{"originalMessage":"boom","stack":"a\\u202erev ##\\u005bwarning]x"}';
    expect(streams.stderr).toBe(`boom\n${json}\n`);
    expect(parseJson(json, z.unknown())).toEqual(detail);
  });

  it("escapes the JSON error envelope, which still parses to the message it held", () => {
    const message = "a\u202erev ##[warning]x";
    reportError(new UnknownError({ originalMessage: message, stack: "trace" }), "json");
    expect(streams.stderr).toBe(
      '{"ok":false,"error":{"category":"unknown","code":"internal","message":"a\\u202erev ##\\u005bwarning]x","remedies":[],"exitCode":1}}\n',
    );
    expect(parseJson(streams.stderr, z.unknown())).toEqual({
      ok: false,
      error: { category: "unknown", code: "internal", message, remedies: [], exitCode: 1 },
    });
  });

  it("offers the client downgrade when the server is below the required version", () => {
    const failure = checkFeatures(
      ["transformJobActivation"],
      createServerProfile({
        edition: "oss",
        version: { kind: "release", tag: "v0.58.0", major: 58, patch: 0 },
        date: null,
        hash: null,
        tokenFeatures: null,
      }),
    );
    assert(failure !== null);
    reportError(new CapabilityError(failure));
    expect(streams.stderr).toBe(
      "This operation requires Metabase v61+ (this server is v0.58.0). Upgrade Metabase to use it.\n" +
        "Or install an `@metabase/cli` release that targets this server.\n" +
        "If this server does support it, rerun with --skip-preflight; a server without it may ignore or rewrite what it does not support and answer without saying so.\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
    expect(process.exitCode).toBe(2);
  });

  const REFRESH_NOTE =
    "The server's version changed since the last probe (was v0.58.0, now v0.61.3); the profile was refreshed — retry the command.";

  function activationRefusalOn58(): CapabilityError {
    const failure = checkFeatures(
      ["transformJobActivation"],
      createServerProfile({
        edition: "oss",
        version: { kind: "release", tag: "v0.58.0", major: 58, patch: 0 },
        date: null,
        hash: null,
        tokenFeatures: null,
      }),
    );
    assert(failure !== null);
    return new CapabilityError(failure);
  }

  it("withholds the client downgrade when the profile was refreshed, since the note says to retry", () => {
    reportError(
      new ProfileRefreshedError(activationRefusalOn58(), REFRESH_NOTE, "safe", "current"),
    );
    expect(streams.stderr).toBe(
      "This operation requires Metabase v61+ (this server is v0.58.0). Upgrade Metabase to use it.\n" +
        `${REFRESH_NOTE}\n` +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
    expect(process.exitCode).toBe(2);
  });

  it("keeps the client's own failure as the detail behind a refreshed-profile refusal", () => {
    process.env["MB_VERBOSE"] = "1";
    const refusal = activationRefusalOn58();
    reportError(new ProfileRefreshedError(refusal, REFRESH_NOTE, "safe", "current"), "json");
    expect(streams.stderr).toBe(
      JSON.stringify({
        ok: false,
        error: {
          category: "capability",
          code: "auth.profile-refreshed",
          message: `${refusal.message}\n${REFRESH_NOTE}`,
          remedies: [REFRESH_NOTE],
          exitCode: 2,
          detail: refusal.developerDetail,
        },
      }) + "\n",
    );
  });

  it("withholds the client downgrade when a premium feature is missing, which no client version supplies", () => {
    const failure = checkFeatures(
      ["library"],
      createServerProfile({
        edition: "oss",
        version: { kind: "release", tag: "v0.61.0", major: 61, patch: 0 },
        date: null,
        hash: null,
        tokenFeatures: null,
      }),
    );
    assert(failure !== null);
    reportError(new CapabilityError(failure));
    expect(streams.stderr).toBe(
      "This operation requires the 'library' premium feature (not enabled on this server).\n" +
        "If this server does support it, rerun with --skip-preflight; a server without it may ignore or rewrite what it does not support and answer without saying so.\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
  });

  it("carries the client downgrade into the JSON envelope, where there is no second line to print it on", () => {
    const failure = checkFeatures(
      ["transformJobActivation"],
      createServerProfile({
        edition: "oss",
        version: { kind: "release", tag: "v0.58.0", major: 58, patch: 0 },
        date: null,
        hash: null,
        tokenFeatures: null,
      }),
    );
    assert(failure !== null);
    reportError(new CapabilityError(failure), "json");
    expect(streams.stderr).toBe(
      JSON.stringify({
        ok: false,
        error: {
          category: "capability",
          code: "server.version-too-old",
          message:
            "This operation requires Metabase v61+ (this server is v0.58.0). Upgrade Metabase to use it.\n" +
            "Or install an `@metabase/cli` release that targets this server.\n" +
            "If this server does support it, rerun with --skip-preflight; a server without it may ignore or rewrite what it does not support and answer without saying so.",
          remedies: [
            "Or install an `@metabase/cli` release that targets this server.",
            "If this server does support it, rerun with --skip-preflight; a server without it may ignore or rewrite what it does not support and answer without saying so.",
          ],
          exitCode: 2,
        },
      }) + "\n",
    );
  });

  function routeMissingError(): HttpError {
    return new HttpError({
      status: 404,
      statusText: "Not Found",
      method: "GET",
      url: "https://m.example.com/api/transform",
      responseHeaders: { "content-type": "text/plain" },
      rawBody: "API endpoint does not exist.",
      serverTag: "v0.58.7",
    });
  }

  it("leaves a missing endpoint no call explained without a remedy line", () => {
    reportError(routeMissingError());
    expect(streams.stderr).toBe(
      "This endpoint is not available on Metabase v0.58.7: GET /api/transform. " +
        "It may require a newer Metabase major version.\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
    expect(process.exitCode).toBe(1);
  });

  it("points a server without the run history at the command that still reads a test's result", () => {
    const beta = createServerProfile({
      edition: "ee",
      version: { kind: "release", tag: "v1.66.0.4-beta", major: 66, patch: 0 },
      date: null,
      hash: null,
      tokenFeatures: { "transforms-testing": true },
    });
    reportError(new CapabilityError(unroutedFeature("dataTestRuns", beta), routeMissingError()));
    expect(streams.stderr).toBe(
      "This operation needs 'dataTestRuns', which this server (v1.66.0.4-beta) should serve by its version, but it has no route for the request. A pre-release build can lack what its release serves; if this is one, a later build may serve it.\n" +
        "To read a test's result without the run history, run it again, which needs the `transforms-testing` license: `mb test run --id <type>-test:<id>`.\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
    expect(process.exitCode).toBe(2);
  });

  function licensedRelease(tag: string, major: number) {
    return createServerProfile({
      edition: "ee",
      version: { kind: "release", tag, major, patch: 0 },
      date: null,
      hash: null,
      tokenFeatures: { "transforms-testing": true },
    });
  }

  function unroutedAnswer(method: string, url: string, serverTag: string): HttpError {
    return new HttpError({
      status: 404,
      statusText: "Not Found",
      method,
      url,
      responseHeaders: { "content-type": "text/plain" },
      rawBody: "API endpoint does not exist.",
      serverTag,
    });
  }

  function runHistoryRefusalOn(tag: string, major: number): CapabilityError {
    const failure = checkFeatures(["dataTestRuns"], licensedRelease(tag, major));
    assert(failure !== null);
    const answer = unroutedAnswer("GET", "https://m.example.com/api/ee/data-test-run", tag);
    return new CapabilityError(failure, answer);
  }

  it("points a server too old for the run history, though not for test runs, at a test run", () => {
    reportError(runHistoryRefusalOn("v1.65.0", 65));
    expect(streams.stderr).toBe(
      "This operation requires Metabase v66+ (this server is v1.65.0). Upgrade Metabase to use it.\n" +
        "Or install an `@metabase/cli` release that targets this server.\n" +
        "To read a test's result without the run history, run it again, which needs the `transforms-testing` license: `mb test run --id <type>-test:<id>`.\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
    expect(process.exitCode).toBe(2);
  });

  it("points no server too old for test runs at a test run, which it refuses too", () => {
    reportError(runHistoryRefusalOn("v1.64.0", 64));
    expect(streams.stderr).toBe(
      "This operation requires Metabase v66+ (this server is v1.64.0). Upgrade Metabase to use it.\n" +
        "Or install an `@metabase/cli` release that targets this server.\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
    expect(process.exitCode).toBe(2);
  });

  function curatedSearchRefusalOn(tag: string, major: number): CapabilityError {
    const failure = checkFeatures(["curatedSearch"], licensedRelease(tag, major));
    assert(failure !== null);
    return new CapabilityError(failure);
  }

  it("points a server too old for curated search at verified search", () => {
    reportError(curatedSearchRefusalOn("v1.66.0", 66));
    expect(streams.stderr).toBe(
      "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.\n" +
        "Or install an `@metabase/cli` release that targets this server.\n" +
        "To find only verified items instead, use --verified, which needs the `content_verification` license.\n" +
        "If this server does support it, rerun with --skip-preflight; a server without it may ignore or rewrite what it does not support and answer without saying so.\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
  });

  it("points no server too old for content verification at verified search", () => {
    reportError(curatedSearchRefusalOn("v1.57.0", 57));
    expect(streams.stderr).not.toContain("--verified");
  });

  it("points no unlicensed server at a test run, which the license refuses too", () => {
    const failure = checkFeatures(
      ["dataTestRuns"],
      createServerProfile({
        edition: "ee",
        version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
        date: null,
        hash: null,
        tokenFeatures: {},
      }),
    );
    assert(failure !== null);
    reportError(new CapabilityError(failure, routeMissingError()));
    expect(streams.stderr).toBe(
      "This operation requires the 'transforms-testing' premium feature (not enabled on this server).\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
  });

  it("names the license a test run needs when it points a Metabase 65 server, whose license it cannot see, at one", () => {
    const failure = checkFeatures(
      ["dataTestRuns"],
      createServerProfile({
        edition: "ee",
        version: { kind: "release", tag: "v1.65.0", major: 65, patch: 0 },
        date: null,
        hash: null,
        tokenFeatures: {},
      }),
    );
    assert(failure !== null);
    reportError(new CapabilityError(failure, routeMissingError()));
    expect(streams.stderr).toBe(
      "This operation requires Metabase v66+ (this server is v1.65.0). Upgrade Metabase to use it.\n" +
        "Or install an `@metabase/cli` release that targets this server.\n" +
        "To read a test's result without the run history, run it again, which needs the `transforms-testing` license: `mb test run --id <type>-test:<id>`.\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
    expect(process.exitCode).toBe(2);
  });

  it("leaves an ordinary HTTP failure without a remedy line", () => {
    reportError(
      new HttpError({
        status: 500,
        statusText: "Internal Server Error",
        method: "GET",
        url: "https://m.example.com/api/transform",
        responseHeaders: { "content-type": "text/plain" },
        rawBody: null,
      }),
    );
    expect(streams.stderr).toBe("Metabase returned 500.\n(rerun with MB_VERBOSE=1 for details)\n");
  });

  function refusalSaying(message: string): HttpError {
    return new HttpError({
      status: 400,
      statusText: "Bad Request",
      method: "POST",
      url: "https://m.example.com/api/ee/segment-test/1/run",
      responseHeaders: { "content-type": "application/json" },
      rawBody: JSON.stringify({ message }),
    });
  }

  it("keeps the line breaks of a multi-line server message", () => {
    reportError(refusalSaying("The query failed to run:\nno such column"));
    expect(streams.stderr).toBe(
      "The query failed to run:\nno such column\n(rerun with MB_VERBOSE=1 for details)\n",
    );
  });

  it("breaks a CI runner's command on a later line of a server message", () => {
    reportError(refusalSaying("The query failed to run:\n  ::error::forged"));
    expect(streams.stderr).toBe(
      "The query failed to run:\n  \\u003a:error::forged\n(rerun with MB_VERBOSE=1 for details)\n",
    );
  });

  it("prints the other control characters of a server message escaped, so it cannot drive the terminal", () => {
    reportError(refusalSaying("The query failed to run:\nno column \u001b[2K\u009b8m\u202etotal"));
    expect(streams.stderr).toBe(
      "The query failed to run:\nno column \\u001b[2K\\u009b8m\\u202etotal\n(rerun with MB_VERBOSE=1 for details)\n",
    );
  });

  it("carries the rejected fields into the JSON error envelope under MB_VERBOSE=1", () => {
    process.env["MB_VERBOSE"] = "1";
    const rawBody = JSON.stringify({ errors: { name: "value must be a non-blank string." } });
    reportError(
      new HttpError({
        status: 400,
        statusText: "Bad Request",
        method: "POST",
        url: "https://m.example.com/api/card",
        responseHeaders: { "content-type": "application/json" },
        rawBody,
      }),
      "json",
    );
    const expected =
      JSON.stringify({
        ok: false,
        error: {
          category: "http",
          code: "http.client-error",
          message: "name: value must be a non-blank string.",
          remedies: [],
          exitCode: 1,
          detail: {
            status: 400,
            statusText: "Bad Request",
            method: "POST",
            url: "https://m.example.com/api/card",
            responseHeaders: { "content-type": "application/json" },
            body: rawBody,
            fieldErrors: { name: "value must be a non-blank string." },
            specificFieldErrors: null,
            errorCode: null,
            nonRemoteSyncedDependencies: null,
            remoteSyncedDependents: null,
            tables: null,
            columns: null,
            tableColumns: null,
            placeholders: null,
          },
        },
      }) + "\n";
    expect(streams.stderr).toBe(expected);
  });

  it("does not append developerDetail JSON when MB_VERBOSE=1 but detail is null", () => {
    process.env["MB_VERBOSE"] = "1";
    reportError(new ConfigError("nope"));
    expect(streams.stderr).toBe("nope\n");
    expect(process.exitCode).toBe(2);
  });

  it("normalizes a non-MetabaseError value (string) into an UnknownError envelope", () => {
    reportError("plain string");
    expect(streams.stderr).toBe("plain string\n(rerun with MB_VERBOSE=1 for details)\n");
    expect(process.exitCode).toBe(1);
  });

  it("prints the JSON-pointer issue path on the stderr line beneath the ValidationError header", () => {
    const schema = z.object({ total: z.number() });
    const result = schema.safeParse({ total: null });
    assert(!result.success, "expected zod failure");
    reportError(
      new ValidationError(
        "https://m.example.com/api/collection/8/items: value did not match expected schema",
        {
          source: "https://m.example.com/api/collection/8/items",
          zodIssues: result.error.issues,
        },
      ),
    );
    expect(streams.stderr).toBe(
      "https://m.example.com/api/collection/8/items: value did not match expected schema\n" +
        "  /total: Invalid input: expected number, received null\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
    expect(process.exitCode).toBe(1);
  });

  it("prints the ResponseShapeError lead and field paths and exits 1", () => {
    const schema = z.object({ version: z.object({ tag: z.string() }) });
    const result = schema.safeParse({ version: {} });
    assert(!result.success, "expected zod failure");
    const error = ResponseShapeError.fromZodIssues({
      kind: "zod",
      method: "GET",
      url: "https://m.example.com/api/session/properties",
      status: 200,
      zodIssues: result.error.issues,
      serverTag: null,
      serverSkew: null,
    });

    reportError(error);

    expect(streams.stderr).toBe(
      "Metabase returned unexpected response shape:\n" +
        "  version.tag: Invalid input: expected string, received undefined\n" +
        "(rerun with MB_VERBOSE=1 for details)\n",
    );
    expect(process.exitCode).toBe(1);
  });

  it("emits a JSON error envelope to stderr (no detail) when format is json", () => {
    reportError(new ConfigError("missing TTY"), "json");
    const expected =
      JSON.stringify({
        ok: false,
        error: {
          category: "config",
          code: "usage.invalid-value",
          message: "missing TTY",
          remedies: [],
          exitCode: 2,
        },
      }) + "\n";
    expect(streams.stderr).toBe(expected);
    expect(process.exitCode).toBe(2);
  });

  it("omits detail from the JSON error envelope when MB_VERBOSE is unset", () => {
    reportError(new UnknownError({ originalMessage: "boom", stack: "trace" }), "json");
    const expected =
      JSON.stringify({
        ok: false,
        error: {
          category: "unknown",
          code: "internal",
          message: "boom",
          remedies: [],
          exitCode: 1,
        },
      }) + "\n";
    expect(streams.stderr).toBe(expected);
    expect(process.exitCode).toBe(1);
  });

  it("includes detail in the JSON error envelope when MB_VERBOSE=1", () => {
    process.env["MB_VERBOSE"] = "1";
    reportError(new UnknownError({ originalMessage: "boom", stack: "trace" }), "json");
    const expected =
      JSON.stringify({
        ok: false,
        error: {
          category: "unknown",
          code: "internal",
          message: "boom",
          remedies: [],
          exitCode: 1,
          detail: { originalMessage: "boom", stack: "trace" },
        },
      }) + "\n";
    expect(streams.stderr).toBe(expected);
  });
});

describe("reportError and the password a URL carries", () => {
  it("never prints the password a request URL carries, in the message or the JSON detail", () => {
    process.env["MB_VERBOSE"] = "1";
    const url = "http://reader:pa%2Fss@other.example.com/api/user/current";

    reportError(
      new NetworkError(
        `Could not reach Metabase: Request cannot be constructed from a URL that includes credentials: ${url}`,
        "unreachable",
        { method: "GET", url, cause: "TypeError" },
      ),
      "json",
    );

    expect(streams.stderr).toBe(
      JSON.stringify({
        ok: false,
        error: {
          category: "network",
          code: "network.unreachable",
          message:
            "Could not reach Metabase: Request cannot be constructed from a URL that includes credentials: http://***@other.example.com/api/user/current",
          remedies: [],
          exitCode: 1,
          detail: {
            method: "GET",
            url: "http://***@other.example.com/api/user/current",
            cause: "TypeError",
          },
        },
      }) + "\n",
    );
  });

  it("masks nothing across the fields of the JSON detail", () => {
    process.env["MB_VERBOSE"] = "1";
    const detail = { originalMessage: "boom at http://mb.internal", stack: "ops@example.com" };

    reportError(new UnknownError(detail));

    expect(streams.stderr).toBe(`boom at http://mb.internal\n${JSON.stringify(detail)}\n`);
  });
});
