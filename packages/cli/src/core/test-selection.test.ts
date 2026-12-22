import { describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { affectedTests, type ChangedFile, pickedTests, serializedTest } from "./test-selection";

const TRANSFORM_PATH = "collections/main/transforms/orders.yaml";
const TEST_PATH = "collections/main/transforms/orders/kept.yaml";
const OTHER_TEST_PATH = "collections/main/transforms/orders/no_negatives.yaml";
const FIXTURE_PATH = "data_test_fixtures/raw_orders.yaml";

const transform = {
  "serdes/meta": [{ model: "Transform" }],
  entity_id: "transformOrders000001",
  name: "orders",
  source: { type: "query" },
  target: { type: "table", name: "orders" },
};
const otherTransform = { ...transform, entity_id: "transformOther0000001", name: "other" };
const fixture = { "serdes/meta": [{ model: "TestFixture" }], entity_id: "fixtureRawOrders00001" };

function test(entityId: string, inputs: unknown[]) {
  return {
    "serdes/meta": [{ model: "TransformTest" }],
    entity_id: entityId,
    transform_id: "transformOrders000001",
    name: entityId,
    inputs,
    expectations: [{ type: "empty", name: "none" }],
  };
}

const fixtureInput = {
  table: { schema: "raw", name: "orders" },
  format: "fixture",
  fixture_id: "fixtureRawOrders00001",
};
const sqlInput = { table: { schema: "raw", name: "orders" }, format: "sql", sql: "SELECT 1" };

function testOf(path: string, document: unknown) {
  const read = serializedTest(path, document);
  if (read === null) {
    throw new Error(`${path} holds no test`);
  }
  return read;
}

const KEPT = testOf(TEST_PATH, test("testKept000000000001", [sqlInput]));
const NO_NEGATIVES = testOf(OTHER_TEST_PATH, test("testNoNegatives00001", [fixtureInput]));
const TESTS = [KEPT, NO_NEGATIVES];

function changed(path: string, base: unknown, head: unknown): ChangedFile {
  return { path, base, head, gone: head === null };
}

describe("serializedTest", () => {
  it("reads a test's own entity id, its entity under test and the fixtures it reads", () => {
    expect(NO_NEGATIVES).toEqual({
      path: OTHER_TEST_PATH,
      entityId: "testNoNegatives00001",
      subject: "transform:transformOrders000001",
      fixtureIds: ["fixtureRawOrders00001"],
    });
  });

  it("reads no test from an entity file", () => {
    expect(serializedTest(TRANSFORM_PATH, transform)).toBeNull();
  });
});

describe("affectedTests", () => {
  it("picks a test whose own file changed", () => {
    expect(affectedTests(TESTS, [changed(TEST_PATH, null, {})])).toEqual(["testKept000000000001"]);
  });

  it("picks every test of an entity whose file changed", () => {
    expect(affectedTests(TESTS, [changed(TRANSFORM_PATH, transform, transform)])).toEqual([
      "testKept000000000001",
      "testNoNegatives00001",
    ]);
  });

  it("picks the tests of an entity a change deleted, by its entity id before the change", () => {
    expect(affectedTests(TESTS, [changed(TRANSFORM_PATH, transform, null)])).toEqual([
      "testKept000000000001",
      "testNoNegatives00001",
    ]);
  });

  it("picks a test that reads a fixture that changed", () => {
    expect(affectedTests(TESTS, [changed(FIXTURE_PATH, fixture, fixture)])).toEqual([
      "testNoNegatives00001",
    ]);
  });

  it("picks no test for a change to an entity none of them tests", () => {
    expect(affectedTests(TESTS, [changed(TRANSFORM_PATH, otherTransform, otherTransform)])).toEqual(
      [],
    );
  });

  it("picks no test for a test file the change deleted", () => {
    expect(affectedTests(TESTS, [changed(TEST_PATH, {}, null)])).toEqual([]);
  });

  it("picks a test whose malformed file the work tree repairs", () => {
    const { transform_id: _, ...malformed } = test("testKept000000000001", [sqlInput]);
    const repaired = test("testKept000000000001", [sqlInput]);
    expect(affectedTests(TESTS, [changed(TEST_PATH, malformed, repaired)])).toEqual([
      "testKept000000000001",
    ]);
  });

  it("picks no test for a malformed entity file none of them tests", () => {
    const { target: _, ...wip } = otherTransform;
    expect(affectedTests(TESTS, [changed("other/wip.yaml", null, wip)])).toEqual([]);
  });
});

describe("pickedTests", () => {
  it("names a test by entity id or by file, in the order named, each once", () => {
    expect(pickedTests([OTHER_TEST_PATH, "testKept000000000001", OTHER_TEST_PATH], TESTS)).toEqual([
      "testNoNegatives00001",
      "testKept000000000001",
    ]);
  });

  it("refuses a file that holds no test among the files sent", () => {
    const pick = () => pickedTests([TRANSFORM_PATH], TESTS);
    expect(pick).toThrow(ConfigError);
    expect(pick).toThrow(`--test ${TRANSFORM_PATH} names no test file among the entity files sent`);
  });

  it("refuses an entity id that no test among the files sent has", () => {
    const pick = () => pickedTests(["testUnknown000000001"], TESTS);
    expect(pick).toThrow(ConfigError);
    expect(pick).toThrow(
      "--test testUnknown000000001 names no test's entity id among the entity files sent",
    );
  });
});
