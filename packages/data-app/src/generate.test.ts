import { assert, describe, expect, it } from "vitest";

import type { TokenFeatures } from "@metabase/client/domain/session-properties";
import { ConfigError } from "@metabase/client/errors";
import { createServerProfile } from "@metabase/client/version/profile";

import { entityExports, generatesFromExports } from "./generate";
import { tableQuery, tableQueryTableId } from "./table-query";

function eeServerAt(major: number, tokenFeatures: TokenFeatures) {
  return createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: `v1.${major}.0`, major, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures,
  });
}

describe("the way a server generates an app's files", () => {
  it.each([
    [65, { "data-apps": true }, true],
    [66, { "data-apps": true }, true],
    [66, { "data-apps": false }, true],
    [67, { "data-apps": true }, false],
    [67, { "data-apps": false }, false],
    [64, { "data-apps": true }, false],
  ])(
    "on v%i with %j, generates from the app's TypeScript exports: %s",
    (major, tokenFeatures, expected) => {
      expect(generatesFromExports(eeServerAt(major, tokenFeatures))).toBe(expected);
    },
  );
});

function sourceNamed(name: string) {
  return { file: `collections/data_actions/${name}.yaml`, entity: { name } };
}

function refusalOf(names: readonly string[]): string {
  let error: unknown = null;
  try {
    entityExports(names.map(sourceNamed));
  } catch (caught) {
    error = caught;
  }
  assert(error instanceof ConfigError, "expected ConfigError");
  return error.message;
}

describe("data app definitions", () => {
  it.each([
    ["Big orders", "bigOrders"],
    ["Orders by month (2026)", "ordersByMonth2026"],
    ["update-order", "updateOrder"],
    ["  Late   orders  ", "lateOrders"],
  ])("exports %j as %s", (name, exportName) => {
    expect(entityExports([sourceNamed(name)])).toEqual([{ exportName, ...sourceNamed(name) }]);
  });

  it.each(["orders_by_month", "TopCustomers", "$kpi", "Revenue", "Delete"])(
    "exports %j, a JavaScript identifier, under its own name",
    (name) => {
      expect(entityExports([sourceNamed(name)])).toEqual([
        { exportName: name, ...sourceNamed(name) },
      ]);
    },
  );

  it("keeps the order of the entities it names", () => {
    const exports = entityExports([sourceNamed("Late orders"), sourceNamed("Big orders")]);

    expect(exports.map((entity) => entity.exportName)).toEqual(["lateOrders", "bigOrders"]);
  });

  it("refuses a name without an ASCII letter or digit, naming its file", () => {
    expect(refusalOf(["Заказы"])).toBe(
      'collections/data_actions/Заказы.yaml: the name "Заказы" has no ASCII letter or digit to name its export: rename it',
    );
  });

  it("refuses a name whose export would start with a digit", () => {
    expect(refusalOf(["2026 orders"])).toBe(
      'collections/data_actions/2026 orders.yaml: the name "2026 orders" would be exported as `2026Orders`, which starts with a digit: rename it',
    );
  });

  it.each([
    ["delete", "delete"],
    ["New!", "new"],
  ])("refuses %j, whose export is the reserved word %s", (name, exportName) => {
    expect(refusalOf([name])).toBe(
      `collections/data_actions/${name}.yaml: the name "${name}" would be exported as \`${exportName}\`, a reserved word of JavaScript: rename it`,
    );
  });

  it.each([
    ["Define query", "defineQuery"],
    ["defineAction", "defineAction"],
  ])("refuses %j, whose export is a function the generated file imports", (name, exportName) => {
    expect(refusalOf([name])).toBe(
      `collections/data_actions/${name}.yaml: the name "${name}" would be exported as \`${exportName}\`, a function the generated file imports: rename it`,
    );
  });

  it("refuses two entities that would share an export, naming both files", () => {
    expect(refusalOf(["Big orders", "big-orders"])).toBe(
      "collections/data_actions/Big orders.yaml and collections/data_actions/big-orders.yaml would both be exported as `bigOrders`: rename one",
    );
  });

  it("builds the external query of a table from its path", () => {
    expect(tableQuery(["Sample Database", "PUBLIC", "ORDERS"])).toEqual({
      "lib/type": "mbql/query",
      database: "Sample Database",
      stages: [
        { "lib/type": "mbql.stage/mbql", "source-table": ["Sample Database", "PUBLIC", "ORDERS"] },
      ],
    });
  });

  it("reads the table's id out of the instance form of its query", () => {
    const instanceQuery = {
      "lib/type": "mbql/query",
      database: 1,
      stages: [{ "lib/type": "mbql.stage/mbql", "source-table": 7 }],
    };

    expect(tableQueryTableId(instanceQuery)).toBe(7);
  });
});
