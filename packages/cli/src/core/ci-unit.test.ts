import { describe, expect, it } from "vitest";

import {
  type DataTestExpectationResult,
  type DataTestRunResult,
} from "@metabase/client/domain/data-test";
import {
  AbortError,
  InternalError,
  NetworkError,
  ResponseShapeError,
  TimeoutError,
} from "@metabase/client/errors";
import { HttpError } from "@metabase/client/http/errors";
import { CapabilityError } from "@metabase/client/version/capability-error";

import {
  type TestRequest,
  lookupStop,
  refusalVerdict,
  testRefusal,
  testVerdict,
  testFailure,
} from "./ci-unit";

type ExpectationStatus = DataTestExpectationResult["status"];

const EXPECTATION_BY_STATUS: Record<ExpectationStatus, DataTestExpectationResult> = {
  passed: { name: "e", type: "empty", status: "passed" },
  failed: { name: "e", type: "empty", status: "failed", columns: [], sample: [], truncated: 0 },
  error: {
    name: "e",
    type: "empty",
    status: "error",
    error: { type: "expectation-failed", message: "broke" },
  },
};

// Server-shaped: Metabase answers `passed` exactly when every expectation passed.
function runResult(statuses: readonly ExpectationStatus[]): DataTestRunResult {
  return {
    status: statuses.every((status) => status === "passed") ? "passed" : "failed",
    tables: {},
    expectations: statuses.map((status) => EXPECTATION_BY_STATUS[status]),
  };
}

function httpError(status: number, statusText: string, body: string): HttpError {
  return new HttpError({
    status,
    statusText,
    method: "POST",
    url: "https://m.example.com/api/ee/transform-test/7/run",
    responseHeaders: { "content-type": "application/json" },
    rawBody: body,
  });
}

function refusalError(errorCode: string): HttpError {
  return httpError(400, "Bad Request", JSON.stringify({ message: "m", "error-code": errorCode }));
}

describe("testVerdict", () => {
  it("passes a test whose expectations all passed", () => {
    expect(testVerdict(runResult(["passed", "passed"]))).toBe("passed");
  });

  it("fails a test with a failed expectation", () => {
    expect(testVerdict(runResult(["passed", "failed"]))).toBe("failed");
  });

  it("reports an error when an expectation's own query broke and none failed", () => {
    expect(testVerdict(runResult(["passed", "error"]))).toBe("error");
  });

  it("lets a failed expectation outrank an errored one, whichever comes first", () => {
    expect([
      testVerdict(runResult(["failed", "error"])),
      testVerdict(runResult(["error", "failed"])),
    ]).toEqual(["failed", "failed"]);
  });

  it("takes the run's own status when no expectation failed or errored", () => {
    expect(testVerdict({ ...runResult(["passed"]), status: "failed" })).toBe("failed");
  });
});

const UNNAMED = { tables: null, table_columns: null, columns: null, placeholders: null };

describe("testRefusal", () => {
  it("reads a typed transform-test refusal, with the tables it names", () => {
    const error = httpError(
      400,
      "Bad Request",
      JSON.stringify({
        message: "The transform reads public.orders with no input.",
        "error-code": "transform-test.missing-inputs",
        tables: ["public.orders"],
      }),
    );

    expect(testRefusal(error)).toEqual({
      error_code: "transform-test.missing-inputs",
      message: "The transform reads public.orders with no input.",
      tables: ["public.orders"],
      table_columns: null,
      columns: null,
      placeholders: null,
    });
  });

  it("reads a transform-test code newer than the client as a refusal", () => {
    expect(testRefusal(refusalError("transform-test.some-new-refusal"))).toEqual({
      error_code: "transform-test.some-new-refusal",
      message: "m",
      ...UNNAMED,
    });
  });

  it("reads the refusal of any test type by its prefix", () => {
    expect(testRefusal(refusalError("card-test.missing-inputs"))).toEqual({
      error_code: "card-test.missing-inputs",
      message: "m",
      ...UNNAMED,
    });
  });

  it("reads the columns, the columns of each table and the placeholders a refusal names", () => {
    const refusals = [
      {
        "error-code": "card-test.missing-input-columns",
        tables: ["public.orders"],
        columns: { "public.orders": ["total"] },
      },
      { "error-code": "card-test.duplicate-output-columns", columns: ["id"] },
      { "error-code": "card-test.unknown-placeholder", placeholders: ["outptu"] },
    ].map((body) =>
      testRefusal(httpError(400, "Bad Request", JSON.stringify({ message: "m", ...body }))),
    );

    expect(refusals).toEqual([
      {
        error_code: "card-test.missing-input-columns",
        message: "m",
        ...UNNAMED,
        tables: ["public.orders"],
        table_columns: { "public.orders": ["total"] },
      },
      {
        error_code: "card-test.duplicate-output-columns",
        message: "m",
        ...UNNAMED,
        columns: ["id"],
      },
      {
        error_code: "card-test.unknown-placeholder",
        message: "m",
        ...UNNAMED,
        placeholders: ["outptu"],
      },
    ]);
  });

  it("does not treat an error code outside a test type's prefix as a refusal", () => {
    expect(testRefusal(refusalError("some-other.code"))).toBeNull();
  });

  it("does not treat an untyped server failure as a refusal", () => {
    expect(
      testRefusal(httpError(500, "Internal Server Error", JSON.stringify({ message: "boom" }))),
    ).toBeNull();
  });

  it("does not treat a non-HTTP error as a refusal", () => {
    expect(testRefusal(new Error("socket hang up"))).toBeNull();
  });
});

describe("refusalVerdict", () => {
  it("fails a test whose transform will not run or parse, since the change is the likelier cause", () => {
    expect(
      ["transform-test.transform-failed", "transform-test.unparseable-source"].map((code) =>
        refusalVerdict({ error_code: code, message: "m", ...UNNAMED }),
      ),
    ).toEqual(["failed", "failed"]);
  });

  it("fails a test of any type whose query will not run, under the code Metabase 66 names it by", () => {
    expect(
      [
        "transform-test.query-failed",
        "card-test.query-failed",
        "segment-test.unparseable-source",
      ].map((code) => refusalVerdict({ error_code: code, message: "m", ...UNNAMED })),
    ).toEqual(["failed", "failed", "failed"]);
  });

  it("fails a test whose card no longer compiles or answers two columns of one name, since the card's own definition is at fault", () => {
    expect(
      ["card-test.uncompilable-subject", "card-test.duplicate-output-columns"].map((code) =>
        refusalVerdict({ error_code: code, message: "m", ...UNNAMED }),
      ),
    ).toEqual(["failed", "failed"]);
  });

  it("refuses a test whose input names a fixture the instance lacks, which is the branch's or the instance's to restore", () => {
    expect(
      refusalVerdict({ error_code: "card-test.missing-fixture", message: "m", ...UNNAMED }),
    ).toBe("refused");
  });

  it("refuses the test for every other refusal code, known to the client or not", () => {
    const others = [
      "transform-test.missing-inputs",
      "card-test.unused-inputs",
      "segment-test.archived-subject",
      "action-test.invalid-parameters",
      "transform-test.some-new-refusal",
    ];

    expect(
      others.map((code) => refusalVerdict({ error_code: code, message: "m", ...UNNAMED })),
    ).toEqual(others.map(() => "refused"));
  });
});

const UNAUTHORIZED = httpError(401, "Unauthorized", JSON.stringify({ message: "Unauthenticated" }));
const FORBIDDEN = httpError(403, "Forbidden", "You don't have permissions to do that.");
const SERVER_ERROR = httpError(500, "Internal Server Error", JSON.stringify({ message: "boom" }));
const RATE_LIMITED = httpError(429, "Too Many Requests", "slow down");
const NOT_FOUND = httpError(404, "Not Found", "Not found.");
const TIMED_OUT = new TimeoutError("Metabase did not answer within 120000 ms.", {
  kind: "http",
  method: "POST",
  url: "https://m.example.com/api/ee/transform-test/7/run",
  timeoutMs: 120_000,
});
const UNREACHABLE = new NetworkError("Could not reach Metabase.", "unreachable", {
  method: "GET",
  url: "https://m.example.com/api/ee/transform-test",
  cause: "ECONNREFUSED",
});
const UNLICENSED = new CapabilityError({
  reason: "missing-token-feature",
  detail: "transform testing",
  feature: "transformTests",
  since: 65,
  tokenFeature: "transforms-testing",
  serverVersion: "v1.65.0",
});

describe("testFailure, a failure that ends the stage", () => {
  it("stops the stage when Metabase rejects the credential, whichever request it rejected", () => {
    const requests: TestRequest[] = ["list", "run"];

    expect(requests.map((request) => testFailure(UNAUTHORIZED, request))).toEqual(
      requests.map(() => ({
        kind: "stop",
        stop: { code: "ci.unauthorized", message: UNAUTHORIZED.message },
      })),
    );
  });

  it("stops the stage when the server has no transform testing", () => {
    expect(testFailure(UNLICENSED, "list")).toEqual({
      kind: "stop",
      stop: { code: "ci.unsupported-server", message: UNLICENSED.message },
    });
  });

  it("stops the stage when Metabase cannot be reached while listing tests", () => {
    expect(testFailure(UNREACHABLE, "list")).toEqual({
      kind: "stop",
      stop: { code: "ci.network-error", message: UNREACHABLE.message },
    });
  });
});

describe("testFailure, a failure that costs one check", () => {
  it("reports a run that failed without a refusal as an error, with the HTTP status", () => {
    expect(
      [SERVER_ERROR, RATE_LIMITED, NOT_FOUND].map((error) => testFailure(error, "run")),
    ).toEqual(
      [SERVER_ERROR, RATE_LIMITED, NOT_FOUND].map((error) => ({
        kind: "check",
        verdict: "error",
        detail: { error_code: "ci.http-error", status: error.status, message: error.message },
      })),
    );
  });

  it("reports a run that timed out or lost its connection as an error with no status", () => {
    expect([testFailure(TIMED_OUT, "run"), testFailure(UNREACHABLE, "run")]).toEqual([
      {
        kind: "check",
        verdict: "error",
        detail: { error_code: "ci.timeout", status: null, message: TIMED_OUT.message },
      },
      {
        kind: "check",
        verdict: "error",
        detail: { error_code: "ci.network-error", status: null, message: UNREACHABLE.message },
      },
    ]);
  });

  it("reports an answer the client cannot read as an error", () => {
    const unreadable = new ResponseShapeError("Metabase answered an unexpected shape.", {
      kind: "decoded",
      source: "transform test run",
      value: null,
    });

    expect(testFailure(unreadable, "run")).toEqual({
      kind: "check",
      verdict: "error",
      detail: { error_code: "ci.unreadable-answer", status: null, message: unreadable.message },
    });
  });

  it("refuses a test the CI identity may not run, naming the permission", () => {
    expect(testFailure(FORBIDDEN, "run")).toEqual({
      kind: "check",
      verdict: "refused",
      detail: {
        error_code: "ci.test-run-forbidden",
        message:
          "Metabase did not let the CI identity run this test: running a test needs read access to it and its entity, and permission to run the entity's query, which for a query written in SQL includes native query access to its database",
      },
    });
  });

  it("refuses an entity whose tests the CI identity may not list, naming the permission", () => {
    expect(testFailure(FORBIDDEN, "list")).toEqual({
      kind: "check",
      verdict: "refused",
      detail: {
        error_code: "ci.test-list-forbidden",
        message:
          "Metabase did not let the CI identity list this entity's tests: listing tests needs Data Studio access",
      },
    });
  });

  it("gives a run refusal its verdict", () => {
    expect(testFailure(refusalError("transform-test.transform-failed"), "run")).toEqual({
      kind: "check",
      verdict: "failed",
      detail: { error_code: "transform-test.transform-failed", message: "m", ...UNNAMED },
    });
  });

  it("reads a transform-test code only on a run", () => {
    expect(testFailure(refusalError("transform-test.unused-inputs"), "list")).toEqual({
      kind: "check",
      verdict: "error",
      detail: { error_code: "ci.http-error", status: 400, message: "m" },
    });
  });
});

describe("testFailure and lookupStop leave a bug or an interrupt to the caller", () => {
  it("answers null for an interrupt or a bug", () => {
    const interrupt = new AbortError();
    const bug = new InternalError("no lookup");

    expect([
      testFailure(interrupt, "run"),
      testFailure(bug, "run"),
      lookupStop(interrupt),
      lookupStop(bug),
    ]).toEqual([null, null, null, null]);
  });
});

describe("lookupStop", () => {
  it("stops the stage on any failure of the entity-id lookup, since every transform needs it", () => {
    expect([lookupStop(SERVER_ERROR), lookupStop(TIMED_OUT), lookupStop(UNAUTHORIZED)]).toEqual([
      { code: "ci.http-error", message: SERVER_ERROR.message },
      { code: "ci.timeout", message: TIMED_OUT.message },
      { code: "ci.unauthorized", message: UNAUTHORIZED.message },
    ]);
  });
});
