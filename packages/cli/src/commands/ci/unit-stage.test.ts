import { describe, expect, it, vi } from "vitest";

import { createClient } from "@metabase/client/client";
import type { DataTestRunResult, DataTestType } from "@metabase/client/domain/data-test";
import { AbortError, ConfigError } from "@metabase/client/errors";
import { HttpError } from "@metabase/client/http/errors";
import type { ClientCredentials } from "@metabase/client/http/transport";
import {
  captureFetch,
  jsonResponse,
  probeResponse,
  routeMissingResponse,
  TEST_USER_AGENT,
} from "@metabase/client/testing/fetch-capture";
import { CapabilityError } from "@metabase/client/version/capability-error";
import { createServerProfile } from "@metabase/client/version/profile";

import type {
  CheckedEntity,
  CheckKind,
  CiEventBody,
  StageSkip,
  StageStop,
} from "../../core/ci-events";
import { NotAuthenticatedError } from "../../core/config";
import { interruptSignal } from "../../runtime/interrupt";

import {
  type InstanceUnitPort,
  type UnitStageTest,
  type UnitScope,
  type UnitStagePort,
  clientPort,
  instanceUnitStage,
  unitStage,
} from "./unit-stage";

const FAILED_RUN: DataTestRunResult = {
  status: "failed",
  tables: {},
  expectations: [
    {
      name: "no negatives",
      type: "empty",
      status: "failed",
      columns: [],
      sample: [{ total: -1 }],
      truncated: 0,
    },
  ],
};

const PASSED_RUN: DataTestRunResult = {
  status: "passed",
  tables: {},
  expectations: [{ name: "no negatives", type: "empty", status: "passed" }],
};

function httpError(status: number, statusText: string, body: string): HttpError {
  return new HttpError({
    status,
    statusText,
    method: "POST",
    url: "https://m.example.com/api/ee/transform-test/4/run",
    responseHeaders: { "content-type": "application/json" },
    rawBody: body,
  });
}

const SERVER_ERROR = httpError(500, "Internal Server Error", JSON.stringify({ message: "boom" }));
const UNAUTHORIZED = httpError(401, "Unauthorized", JSON.stringify({ message: "Unauthenticated" }));
const FORBIDDEN = httpError(403, "Forbidden", JSON.stringify({ message: "no" }));
const ROUTE_MISSING = httpError(404, "Not Found", JSON.stringify("API endpoint does not exist."));
const REFUSED = httpError(
  400,
  "Bad Request",
  JSON.stringify({ message: "no input for orders", "error-code": "card-test.missing-inputs" }),
);

const TOO_OLD_FOR_CARD_TESTS = new CapabilityError({
  reason: "version-too-old",
  detail: "no card tests",
  feature: "cardTests",
  since: 66,
  tokenFeature: "transforms-testing",
  serverVersion: "v1.65.0",
});

const UNROUTED_CARD_TESTS = new CapabilityError(
  {
    reason: "route-missing",
    detail: "no card-test route",
    feature: "cardTests",
    since: 66,
    tokenFeature: "transforms-testing",
    serverVersion: "v1.66.0-beta",
  },
  ROUTE_MISSING,
);

const UNROUTED_TRANSFORM_TESTS = new CapabilityError(
  {
    reason: "route-missing",
    detail: "no transform-test route",
    feature: "transformTests",
    since: 65,
    tokenFeature: "transforms-testing",
    serverVersion: "v1.66.0-beta",
  },
  ROUTE_MISSING,
);

const UNROUTED_TRANSFORM_READ = new CapabilityError(
  {
    reason: "route-missing",
    detail: "no transform route",
    feature: "transforms",
    since: 59,
    tokenFeature: null,
    serverVersion: "v1.66.0-beta",
  },
  ROUTE_MISSING,
);

const UNLICENSED_FOR_CARD_TESTS = new CapabilityError({
  reason: "missing-token-feature",
  detail: "no transforms-testing",
  feature: "cardTests",
  since: 66,
  tokenFeature: "transforms-testing",
  serverVersion: "v1.66.0",
});

const UNLICENSED_FOR_TRANSFORM_TESTS = new CapabilityError({
  reason: "missing-token-feature",
  detail: "no transforms-testing",
  feature: "transformTests",
  since: 65,
  tokenFeature: "transforms-testing",
  serverVersion: "v1.66.0",
});

const TOO_OLD_FOR_DATA_TESTS = new CapabilityError({
  reason: "version-too-old",
  detail: "no data tests",
  feature: "transformTests",
  since: 65,
  tokenFeature: "transforms-testing",
  serverVersion: "v1.64.0",
});

const TESTS: Readonly<Record<DataTestType, readonly UnitStageTest[]>> = {
  transform: [
    { id: 9, name: "second", entityId: 7 },
    { id: 4, name: "first", entityId: 7 },
  ],
  card: [{ id: 34, name: "revenue ignores refunds", entityId: 12 }],
  segment: [],
  measure: [],
  action: [],
};

const ORDERS_TRANSFORM: CheckedEntity = {
  type: "transform",
  entity_id: "AbCdEfGhIjKlMnOpQrStU",
  name: "orders",
};
const REVENUE_CARD: CheckedEntity = {
  type: "card",
  entity_id: "VwXyZaBcDeFgHiJkLmNoP",
  name: "revenue",
};

function changed(checked: CheckedEntity[], tested: string[] = []): UnitScope {
  return { checked, tested: new Set(tested) };
}

const BOTH = changed([ORDERS_TRANSFORM, REVENUE_CARD]);

const FOUND = new Map([
  ["transform:AbCdEfGhIjKlMnOpQrStU", { kind: "found", id: 7 } as const],
  ["card:VwXyZaBcDeFgHiJkLmNoP", { kind: "found", id: 12 } as const],
]);

function port(overrides: Partial<UnitStagePort>): UnitStagePort {
  return {
    lookUpEntities: async () => FOUND,
    readEntity: async () => ({ archived: false }),
    listTests: async (type) => TESTS[type],
    runTest: async () => PASSED_RUN,
    nowMs: () => 0,
    ...overrides,
  };
}

interface StageRun {
  checks: CiEventBody[];
  stopped: StageStop | StageSkip | null;
}

async function runStage(stagePort: UnitStagePort, scope: UnitScope = BOTH): Promise<StageRun> {
  const checks: CiEventBody[] = [];
  const stopped = await unitStage(scope, async () => stagePort).run((check) =>
    checks.push({ type: "check.result", stage: "unit", ...check }),
  );
  return { checks, stopped };
}

function testCheck(
  kind: CheckKind,
  id: string,
  label: string,
  verdict: "passed" | "failed" | "error" | "refused",
  detail: unknown,
): CiEventBody {
  return {
    type: "check.result",
    stage: "unit",
    check: { kind, id, label },
    verdict,
    warnings: [],
    ms: 0,
    detail,
  };
}

describe("unitStage", () => {
  it("runs each entity's tests, listed by its id on the instance, labelled with its name", async () => {
    const listTests = vi.fn(async (type: DataTestType) => TESTS[type]);
    const result = await runStage(port({ listTests }));

    expect(listTests.mock.calls).toEqual([
      ["transform", 7],
      ["card", 12],
    ]);
    expect(result).toEqual({
      checks: [
        testCheck("transform-test", "4", "orders: first", "passed", PASSED_RUN),
        testCheck("transform-test", "9", "orders: second", "passed", PASSED_RUN),
        testCheck("card-test", "34", "revenue: revenue ignores refunds", "passed", PASSED_RUN),
      ],
      stopped: null,
    });
  });

  it("refuses an entity the instance does not hold, and one whose entity id is invalid", async () => {
    const lookups = new Map([
      ["transform:AbCdEfGhIjKlMnOpQrStU", { kind: "not-found" } as const],
      ["card:VwXyZaBcDeFgHiJkLmNoP", { kind: "invalid-entity-id" } as const],
    ]);
    const result = await runStage(port({ lookUpEntities: async () => lookups }));

    expect(result.checks).toEqual([
      testCheck("transform-test", ORDERS_TRANSFORM.entity_id, "orders", "refused", {
        error_code: "ci.entity-not-on-instance",
        message:
          "the entity is in the branch but not on the Metabase instance; load the branch into it first",
      }),
      testCheck("card-test", REVENUE_CARD.entity_id, "revenue", "refused", {
        error_code: "ci.invalid-entity-id",
        message: "the entity's entity_id in the branch is not a valid entity id",
      }),
    ]);
  });

  it("refuses an entity the branch tests when the instance lists no test for it", async () => {
    const result = await runStage(
      port({ listTests: async () => [] }),
      changed([REVENUE_CARD], [`card:${REVENUE_CARD.entity_id}`]),
    );

    expect(result.checks).toEqual([
      testCheck("card-test", REVENUE_CARD.entity_id, "revenue", "refused", {
        error_code: "ci.no-tests-on-instance",
        message:
          "the branch has a test for this entity, but the Metabase instance lists none, so no test ran; load the branch into it first",
      }),
    ]);
  });

  it("reports nothing for an entity with no tests that the branch does not test", async () => {
    const result = await runStage(port({ listTests: async () => [] }));

    expect(result).toEqual({ checks: [], stopped: null });
  });

  it("refuses an entity the CI identity cannot read, since Metabase would hide its tests", async () => {
    const result = await runStage(
      port({
        readEntity: async () => {
          throw FORBIDDEN;
        },
      }),
      changed([REVENUE_CARD]),
    );

    expect(result.checks).toEqual([
      testCheck("card-test", REVENUE_CARD.entity_id, "revenue", "refused", {
        error_code: "ci.entity-unreadable",
        message:
          "the CI identity cannot read this entity, so Metabase hides its tests; give it read access to the entity (for a transform, query access to every table it reads)",
      }),
    ]);
  });

  it.each([
    [
      "the instance does not hold",
      {
        lookUpEntities: async () =>
          new Map([[`card:${REVENUE_CARD.entity_id}`, { kind: "not-found" } as const]]),
      },
      {
        error_code: "ci.entity-not-on-instance",
        message:
          "the entity is in the branch but not on the Metabase instance; load the branch into it first",
      },
    ],
    [
      "the CI identity cannot read",
      {
        readEntity: async () => {
          throw FORBIDDEN;
        },
      },
      {
        error_code: "ci.entity-unreadable",
        message:
          "the CI identity cannot read this entity, so Metabase hides its tests; give it read access to the entity (for a transform, query access to every table it reads)",
      },
    ],
  ])(
    "reports nothing for an untested card %s on a server not licensed for card tests",
    async (_case, overrides: Partial<UnitStagePort>, testedRefusal) => {
      const unlicensed = port({
        ...overrides,
        listTests: async (type) => {
          if (type === "card") {
            throw UNLICENSED_FOR_CARD_TESTS;
          }
          return TESTS[type];
        },
      });

      expect(
        await runStage(unlicensed, changed([REVENUE_CARD], [`card:${REVENUE_CARD.entity_id}`])),
      ).toEqual({
        checks: [
          testCheck("card-test", REVENUE_CARD.entity_id, "revenue", "refused", testedRefusal),
        ],
        stopped: null,
      });
      expect(await runStage(unlicensed, changed([REVENUE_CARD]))).toEqual({
        checks: [],
        stopped: null,
      });
    },
  );

  describe("on a server not licensed for card tests, after a missing card", () => {
    const OTHER_CARD: CheckedEntity = {
      type: "card",
      entity_id: "QrStUvWxYzAbCdEfGhIjK",
      name: "margin",
    };
    const lookups = new Map([
      [`card:${REVENUE_CARD.entity_id}`, { kind: "not-found" } as const],
      [`card:${OTHER_CARD.entity_id}`, { kind: "found", id: 13 } as const],
    ]);

    function failingRead(error: unknown): UnitStagePort {
      return port({
        lookUpEntities: async () => lookups,
        readEntity: async () => {
          throw error;
        },
        listTests: async () => {
          throw UNLICENSED_FOR_CARD_TESTS;
        },
      });
    }

    it("still stops on a rejected credential reading an untested card", async () => {
      expect(
        await runStage(failingRead(UNAUTHORIZED), changed([REVENUE_CARD, OTHER_CARD])),
      ).toEqual({
        checks: [],
        stopped: { code: "ci.unauthorized", message: UNAUTHORIZED.message },
      });
    });

    it("still ends on an interrupt reading an untested card", async () => {
      const interrupt = new AbortError();

      await expect(
        runStage(failingRead(interrupt), changed([REVENUE_CARD, OTHER_CARD])),
      ).rejects.toBe(interrupt);
    });
  });

  it("refuses an archived entity the branch tests without listing its tests, since Metabase runs none", async () => {
    const listTests = vi.fn(async (type: DataTestType) => TESTS[type]);
    const result = await runStage(
      port({ readEntity: async () => ({ archived: true }), listTests }),
      changed([REVENUE_CARD], [`card:${REVENUE_CARD.entity_id}`]),
    );

    expect(listTests).not.toHaveBeenCalled();
    expect(result).toEqual({
      checks: [
        testCheck("card-test", REVENUE_CARD.entity_id, "revenue", "refused", {
          error_code: "ci.entity-archived",
          message:
            "the branch has a test for this entity, but the entity is archived on the Metabase instance, and Metabase runs no test of an archived entity; unarchive it, or delete its tests",
        }),
      ],
      stopped: null,
    });
  });

  it("reports nothing for an archived entity the branch does not test", async () => {
    const result = await runStage(
      port({ readEntity: async () => ({ archived: true }) }),
      changed([REVENUE_CARD]),
    );

    expect(result).toEqual({ checks: [], stopped: null });
  });

  it.each([
    ["the server is too old for", TOO_OLD_FOR_CARD_TESTS],
    ["the server has no route for yet", ROUTE_MISSING],
    ["the server's build has no route for, though its version should", UNROUTED_CARD_TESTS],
    ["the server's license does not grant", UNLICENSED_FOR_CARD_TESTS],
  ])("reports nothing for an entity whose type %s", async (_case, error) => {
    const result = await runStage(
      port({
        listTests: async (type) => {
          if (type === "card") {
            throw error;
          }
          return TESTS[type];
        },
      }),
    );

    expect(result).toEqual({
      checks: [
        testCheck("transform-test", "4", "orders: first", "passed", PASSED_RUN),
        testCheck("transform-test", "9", "orders: second", "passed", PASSED_RUN),
      ],
      stopped: null,
    });
  });

  it.each([
    ["is too old for", TOO_OLD_FOR_CARD_TESTS],
    ["is not licensed for", UNLICENSED_FOR_CARD_TESTS],
  ])(
    "refuses an entity the branch tests whose type the server %s, and runs the others",
    async (_case, error) => {
      const result = await runStage(
        port({
          listTests: async (type) => {
            if (type === "card") {
              throw error;
            }
            return TESTS[type];
          },
        }),
        changed([ORDERS_TRANSFORM, REVENUE_CARD], [`card:${REVENUE_CARD.entity_id}`]),
      );

      expect(result).toEqual({
        checks: [
          testCheck("transform-test", "4", "orders: first", "passed", PASSED_RUN),
          testCheck("transform-test", "9", "orders: second", "passed", PASSED_RUN),
          testCheck("card-test", REVENUE_CARD.entity_id, "revenue", "refused", {
            error_code: "ci.test-type-unsupported",
            message:
              "the branch has a test for this entity, but the Metabase instance cannot run tests of its type, so no test ran",
          }),
        ],
        stopped: null,
      });
    },
  );

  it.each([
    ["is not licensed for transform tests", ORDERS_TRANSFORM, UNLICENSED_FOR_TRANSFORM_TESTS],
    ["has no data tests", ORDERS_TRANSFORM, TOO_OLD_FOR_DATA_TESTS],
  ])("stops when the server %s", async (_case, entity, error) => {
    const result = await runStage(
      port({
        listTests: async () => {
          throw error;
        },
      }),
      changed([entity]),
    );

    expect(result).toEqual({
      checks: [],
      stopped: { code: "ci.unsupported-server", message: error.message },
    });
  });

  it("errors a transform whose test list has no route, rather than passing it", async () => {
    const result = await runStage(
      port({
        listTests: async (type) => {
          if (type === "transform") {
            throw ROUTE_MISSING;
          }
          return TESTS[type];
        },
      }),
      changed([ORDERS_TRANSFORM]),
    );

    expect(result).toEqual({
      checks: [
        testCheck("transform-test", ORDERS_TRANSFORM.entity_id, "orders", "error", {
          error_code: "ci.http-error",
          status: 404,
          message: ROUTE_MISSING.message,
        }),
      ],
      stopped: null,
    });
  });

  it("errors an entity the server's build has no route to read, and checks the next entity", async () => {
    const result = await runStage(
      port({
        readEntity: async (type) => {
          if (type === "transform") {
            throw UNROUTED_TRANSFORM_READ;
          }
          return { archived: false };
        },
      }),
    );

    expect(result).toEqual({
      checks: [
        testCheck("transform-test", ORDERS_TRANSFORM.entity_id, "orders", "error", {
          error_code: "ci.http-error",
          status: 404,
          message: "no transform route",
        }),
        testCheck("card-test", "34", "revenue: revenue ignores refunds", "passed", PASSED_RUN),
      ],
      stopped: null,
    });
  });

  it("errors a transform whose test list the server's build has no route for, and checks the next entity", async () => {
    const result = await runStage(
      port({
        listTests: async (type) => {
          if (type === "transform") {
            throw UNROUTED_TRANSFORM_TESTS;
          }
          return TESTS[type];
        },
      }),
    );

    expect(result).toEqual({
      checks: [
        testCheck("transform-test", ORDERS_TRANSFORM.entity_id, "orders", "error", {
          error_code: "ci.http-error",
          status: 404,
          message: "no transform-test route",
        }),
        testCheck("card-test", "34", "revenue: revenue ignores refunds", "passed", PASSED_RUN),
      ],
      stopped: null,
    });
  });

  it("stops when the entity-id lookup gets a rejected credential", async () => {
    const result = await runStage(
      port({
        lookUpEntities: async () => {
          throw UNAUTHORIZED;
        },
      }),
    );

    expect(result).toEqual({
      checks: [],
      stopped: { code: "ci.unauthorized", message: UNAUTHORIZED.message },
    });
  });

  it("fails a test with a failed expectation", async () => {
    const stagePort = port({ runTest: async () => FAILED_RUN });

    expect((await runStage(stagePort, changed([REVENUE_CARD]))).checks).toEqual([
      testCheck("card-test", "34", "revenue: revenue ignores refunds", "failed", FAILED_RUN),
    ]);
  });

  it("reports a test Metabase refuses to run, and keeps running the others", async () => {
    const stagePort = port({
      runTest: async (type) => {
        if (type === "card") {
          throw REFUSED;
        }
        return PASSED_RUN;
      },
    });

    expect((await runStage(stagePort, changed([REVENUE_CARD, ORDERS_TRANSFORM]))).checks).toEqual([
      testCheck("card-test", "34", "revenue: revenue ignores refunds", "refused", {
        error_code: "card-test.missing-inputs",
        message: "no input for orders",
        tables: null,
        table_columns: null,
        columns: null,
        placeholders: null,
      }),
      testCheck("transform-test", "4", "orders: first", "passed", PASSED_RUN),
      testCheck("transform-test", "9", "orders: second", "passed", PASSED_RUN),
    ]);
  });

  it("reports a run that failed with a 500 as an error check, and runs the next test", async () => {
    const stagePort = port({
      runTest: async (_type, testId) => {
        if (testId === 4) {
          throw SERVER_ERROR;
        }
        return PASSED_RUN;
      },
    });

    expect((await runStage(stagePort)).checks).toEqual([
      testCheck("transform-test", "4", "orders: first", "error", {
        error_code: "ci.http-error",
        status: 500,
        message: SERVER_ERROR.message,
      }),
      testCheck("transform-test", "9", "orders: second", "passed", PASSED_RUN),
      testCheck("card-test", "34", "revenue: revenue ignores refunds", "passed", PASSED_RUN),
    ]);
  });

  it("reports a run the server's build has no route for as an error check, and runs the next test", async () => {
    const stagePort = port({
      runTest: async (type) => {
        if (type === "card") {
          throw UNROUTED_CARD_TESTS;
        }
        return PASSED_RUN;
      },
    });

    expect(await runStage(stagePort, changed([REVENUE_CARD, ORDERS_TRANSFORM]))).toEqual({
      checks: [
        testCheck("card-test", "34", "revenue: revenue ignores refunds", "error", {
          error_code: "ci.http-error",
          status: 404,
          message: "no card-test route",
        }),
        testCheck("transform-test", "4", "orders: first", "passed", PASSED_RUN),
        testCheck("transform-test", "9", "orders: second", "passed", PASSED_RUN),
      ],
      stopped: null,
    });
  });

  it("reports an entity whose test list failed with a 500 as an error check, and checks the next one", async () => {
    const stagePort = port({
      listTests: async (type) => {
        if (type === "transform") {
          throw SERVER_ERROR;
        }
        return TESTS[type];
      },
    });

    expect((await runStage(stagePort)).checks).toEqual([
      testCheck("transform-test", ORDERS_TRANSFORM.entity_id, "orders", "error", {
        error_code: "ci.http-error",
        status: 500,
        message: SERVER_ERROR.message,
      }),
      testCheck("card-test", "34", "revenue: revenue ignores refunds", "passed", PASSED_RUN),
    ]);
  });

  it("stops at a rejected credential, keeping the checks already reported", async () => {
    const stagePort = port({
      runTest: async (_type, testId) => {
        if (testId === 9) {
          throw UNAUTHORIZED;
        }
        return PASSED_RUN;
      },
    });

    expect(await runStage(stagePort)).toEqual({
      checks: [testCheck("transform-test", "4", "orders: first", "passed", PASSED_RUN)],
      stopped: { code: "ci.unauthorized", message: UNAUTHORIZED.message },
    });
  });

  it("rethrows an error outside the client's failures, since it is a bug", async () => {
    const bug = new TypeError("undefined is not a function");
    const stagePort = port({
      runTest: async () => {
        throw bug;
      },
    });

    await expect(runStage(stagePort)).rejects.toBe(bug);
  });

  it("measures each test's duration on the port's clock", async () => {
    let clock = 0;
    const stagePort = port({
      runTest: async () => {
        clock += 250;
        return PASSED_RUN;
      },
      nowMs: () => clock,
    });

    expect((await runStage(stagePort, changed([REVENUE_CARD]))).checks).toEqual([
      {
        ...testCheck("card-test", "34", "revenue: revenue ignores refunds", "passed", PASSED_RUN),
        ms: 250,
      },
    ]);
  });

  it("does not connect when built, only when it runs", async () => {
    const connect = vi.fn(async () => port({}));
    const stage = unitStage(BOTH, connect);

    expect(connect).not.toHaveBeenCalled();
    await stage.run(() => {});
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("ends without a test run, saying why, when no Metabase credential is configured", async () => {
    const missing = new NotAuthenticatedError("no credential for https://mb.example.com");
    const stopped = await unitStage(BOTH, async () => {
      throw missing;
    }).run(() => {});

    expect(stopped).toEqual({
      code: "ci.no-credential",
      message: `no Metabase credential, so the tests did not run: ${missing.message}`,
    });
  });

  it("rethrows any other config error from connecting", async () => {
    const config = new ConfigError("profile is bound to another URL");

    await expect(
      unitStage(BOTH, async () => {
        throw config;
      }).run(() => {}),
    ).rejects.toBe(config);
  });
});

// Out of id order within each type and entity, so the stage's own order shows.
const INSTANCE_TESTS: Readonly<Record<DataTestType, readonly UnitStageTest[]>> = {
  transform: [
    { id: 9, name: "late", entityId: 8 },
    { id: 4, name: "second", entityId: 7 },
    { id: 2, name: "first", entityId: 7 },
  ],
  card: [{ id: 34, name: "revenue ignores refunds", entityId: 12 }],
  segment: [{ id: 50, name: "only active", entityId: 3 }],
  measure: [],
  action: [],
};

const ENTITY_NAMES: Readonly<Record<DataTestType, ReadonlyMap<number, string>>> = {
  transform: new Map([
    [7, "orders"],
    [8, "refunds"],
  ]),
  card: new Map([[12, "revenue"]]),
  segment: new Map([[3, "active customers"]]),
  measure: new Map(),
  action: new Map(),
};

function instancePort(overrides: Partial<InstanceUnitPort>): InstanceUnitPort {
  return {
    listTests: async (type) => INSTANCE_TESTS[type],
    entityName: async (type, id) => {
      const name = ENTITY_NAMES[type].get(id);
      if (name === undefined) {
        throw new Error(`no ${type} ${id} in the fixture`);
      }
      return name;
    },
    runTest: async () => PASSED_RUN,
    nowMs: () => 0,
    ...overrides,
  };
}

async function runInstanceStage(stagePort: InstanceUnitPort): Promise<StageRun> {
  const checks: CiEventBody[] = [];
  const stopped = await instanceUnitStage(async () => stagePort).run((check) =>
    checks.push({ type: "check.result", stage: "unit", ...check }),
  );
  return { checks, stopped };
}

const TRANSFORM_CHECKS = [
  testCheck("transform-test", "2", "orders: first", "passed", PASSED_RUN),
  testCheck("transform-test", "4", "orders: second", "passed", PASSED_RUN),
  testCheck("transform-test", "9", "refunds: late", "passed", PASSED_RUN),
];
const CARD_CHECKS = [
  testCheck("card-test", "34", "revenue: revenue ignores refunds", "passed", PASSED_RUN),
];
const SEGMENT_CHECKS = [
  testCheck("segment-test", "50", "active customers: only active", "passed", PASSED_RUN),
];

function failingList(failing: DataTestType, error: Error): InstanceUnitPort["listTests"] {
  return async (type) => {
    if (type === failing) {
      throw error;
    }
    return INSTANCE_TESTS[type];
  };
}

describe("instanceUnitStage", () => {
  it("runs every test by type, then by its entity's id, then by its own id, labelled with the entity's name", async () => {
    expect(await runInstanceStage(instancePort({}))).toEqual({
      checks: [...TRANSFORM_CHECKS, ...CARD_CHECKS, ...SEGMENT_CHECKS],
      stopped: null,
    });
  });

  it("lists each type's tests only after the previous type's tests ran, asking for every entity", async () => {
    const calls: string[] = [];
    const stagePort = instancePort({
      listTests: async (type, entityId) => {
        calls.push(`list ${type} ${String(entityId)}`);
        return INSTANCE_TESTS[type];
      },
      runTest: async (type, testId) => {
        calls.push(`run ${type} ${testId}`);
        return PASSED_RUN;
      },
    });

    await runInstanceStage(stagePort);

    expect(calls).toEqual([
      "list transform null",
      "run transform 2",
      "run transform 4",
      "run transform 9",
      "list card null",
      "run card 34",
      "list segment null",
      "run segment 50",
      "list measure null",
      "list action null",
    ]);
  });

  it("passes with no check on an instance with no test", async () => {
    expect(await runInstanceStage(instancePort({ listTests: async () => [] }))).toEqual({
      checks: [],
      stopped: null,
    });
  });

  it("stops at a failed list, keeping the checks of the types already run", async () => {
    expect(
      await runInstanceStage(instancePort({ listTests: failingList("segment", SERVER_ERROR) })),
    ).toEqual({
      checks: [...TRANSFORM_CHECKS, ...CARD_CHECKS],
      stopped: { code: "ci.http-error", message: SERVER_ERROR.message },
    });
  });

  it("stops, rather than passing with no check, when the first list fails", async () => {
    expect(
      await runInstanceStage(instancePort({ listTests: failingList("transform", SERVER_ERROR) })),
    ).toEqual({
      checks: [],
      stopped: { code: "ci.http-error", message: SERVER_ERROR.message },
    });
  });

  it("stops with ci.test-list-forbidden when the credential may not list tests", async () => {
    expect(
      await runInstanceStage(instancePort({ listTests: failingList("card", FORBIDDEN) })),
    ).toEqual({
      checks: TRANSFORM_CHECKS,
      stopped: {
        code: "ci.test-list-forbidden",
        message:
          "Metabase did not let the CI identity list the instance's tests: listing tests needs Data Studio access",
      },
    });
  });

  it("stops with ci.unsupported-server on a server that can't test transforms", async () => {
    expect(
      await runInstanceStage(
        instancePort({ listTests: failingList("transform", UNLICENSED_FOR_TRANSFORM_TESTS) }),
      ),
    ).toEqual({
      checks: [],
      stopped: { code: "ci.unsupported-server", message: UNLICENSED_FOR_TRANSFORM_TESTS.message },
    });
  });

  it("leaves out a type the server can't test, and runs the next", async () => {
    expect(
      await runInstanceStage(
        instancePort({ listTests: failingList("card", UNLICENSED_FOR_CARD_TESTS) }),
      ),
    ).toEqual({ checks: [...TRANSFORM_CHECKS, ...SEGMENT_CHECKS], stopped: null });
  });

  it("labels the tests of an entity it can't read by the entity's id, warning once", async () => {
    const named = instancePort({});
    const stagePort = instancePort({
      entityName: async (type, id) => {
        if (type === "transform" && id === 7) {
          throw FORBIDDEN;
        }
        return named.entityName(type, id);
      },
    });

    expect((await runInstanceStage(stagePort)).checks).toEqual([
      {
        ...testCheck("transform-test", "2", "transform 7: first", "passed", PASSED_RUN),
        warnings: [
          {
            code: "entity-name-unavailable",
            message: `transform 7 could not be read, so its tests are labelled by its id: (ci.entity-unreadable) ${FORBIDDEN.message}`,
          },
        ],
      },
      testCheck("transform-test", "4", "transform 7: second", "passed", PASSED_RUN),
      testCheck("transform-test", "9", "refunds: late", "passed", PASSED_RUN),
      ...CARD_CHECKS,
      ...SEGMENT_CHECKS,
    ]);
  });
});

const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const SERVER_66 = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: {},
});

function clientOver(responses: Response[]) {
  const capture = captureFetch(responses);
  const client = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
  });
  return { client, capture };
}

describe("clientPort", () => {
  it("looks up each type in its own request, so types that share an entity id keep their own answers", async () => {
    const sharedId = REVENUE_CARD.entity_id;
    const { client } = clientOver([
      jsonResponse({ entity_ids: { [sharedId]: { status: "ok", type: "card", id: 12 } } }),
      jsonResponse({ entity_ids: { [sharedId]: { status: "not-found", type: "action" } } }),
    ]);
    const translate = vi.spyOn(client.eidTranslation, "translate");

    const lookups = await clientPort(client).lookUpEntities([
      REVENUE_CARD,
      { type: "action", entity_id: sharedId, name: "rename" },
    ]);

    expect(translate.mock.calls).toEqual([
      [{ entity_ids: { card: [sharedId] } }, { signal: interruptSignal }],
      [{ entity_ids: { action: [sharedId] } }, { signal: interruptSignal }],
    ]);
    expect(lookups).toEqual(
      new Map([
        [`card:${sharedId}`, { kind: "found", id: 12 }],
        [`action:${sharedId}`, { kind: "not-found" }],
      ]),
    );
  });

  it("reads whether a card is archived from the card itself", async () => {
    const { client, capture } = clientOver([
      jsonResponse({
        id: 12,
        name: "revenue",
        type: "question",
        display: "table",
        description: null,
        archived: true,
        query_type: "native",
        database_id: 1,
        table_id: null,
        collection_id: null,
        entity_id: REVENUE_CARD.entity_id,
        creator_id: 1,
        dataset_query: {},
        visualization_settings: {},
        collection_position: null,
        parameters: [],
        result_metadata: null,
      }),
    ]);

    expect(await clientPort(client).readEntity("card", 12)).toEqual({ archived: true });
    expect(capture.calls.map((call) => call.url)).toEqual(["https://mb.example.com/api/card/12"]);
  });

  it("reads an action the server answers 404 for as archived", async () => {
    const { client, capture } = clientOver([
      probeResponse(SERVER_66),
      jsonResponse("Not found.", 404),
    ]);

    expect(await clientPort(client).readEntity("action", 12)).toEqual({ archived: true });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/api/session/properties",
      "https://mb.example.com/api/action/12",
    ]);
  });

  it("does not read an action as archived when the server's version answers 404", async () => {
    const { client } = clientOver([jsonResponse("Not found.", 404)]);

    await expect(clientPort(client).readEntity("action", 12)).rejects.toSatisfy(
      (error) => error instanceof HttpError && error.status === 404,
    );
  });

  it.each([
    ["the caller may not read", jsonResponse("You don't have permissions to do that.", 403), 403],
    ["of a server without the route", routeMissingResponse(), 404],
  ])("does not read an action %s as archived", async (_, answer, status) => {
    const { client } = clientOver([probeResponse(SERVER_66), answer]);

    await expect(clientPort(client).readEntity("action", 12)).rejects.toSatisfy(
      (error) => error instanceof HttpError && error.status === status,
    );
  });

  it("runs a test with the 120 s per-test timeout and the interrupt signal", async () => {
    const { client } = clientOver([jsonResponse(PASSED_RUN)]);
    const run = vi.spyOn(client.dataTest, "run");

    await clientPort(client).runTest("card", 34);

    expect(run.mock.calls).toEqual([["card", 34, { timeoutMs: 120_000, signal: interruptSignal }]]);
  });
});
