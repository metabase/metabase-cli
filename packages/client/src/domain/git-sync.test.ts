import { describe, expect, it } from "vitest";

import { createServerProfile } from "../version/profile";

import {
  isSyncTaskFailed,
  isSyncTaskTerminal,
  syncDirtyItemSchema,
  type SyncTaskStatus,
} from "./git-sync";

const ALL_STATUSES: SyncTaskStatus[] = [
  "running",
  "successful",
  "errored",
  "cancelled",
  "timed-out",
  "conflict",
];

describe("isSyncTaskTerminal", () => {
  it("returns false only for the running status", () => {
    const terminal = ALL_STATUSES.filter((status) => isSyncTaskTerminal(status));
    expect(terminal).toEqual(["successful", "errored", "cancelled", "timed-out", "conflict"]);
  });
});

describe("isSyncTaskFailed", () => {
  it("returns true only for errored, timed-out, and conflict (not successful or cancelled)", () => {
    const failures = ALL_STATUSES.filter((status) => isSyncTaskFailed(status));
    expect(failures).toEqual(["errored", "timed-out", "conflict"]);
  });
});

const SERVER_66 = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: {},
});

describe("syncDirtyItemSchema", () => {
  it("places a changed segment test in the collection of its segment's table", () => {
    const sales = { id: 3, name: "Sales", type: null };
    const wire = {
      id: 5,
      model: "segmenttest",
      name: "keeps paid orders",
      sync_status: "update",
      data: {
        name: "keeps paid orders",
        segment: {
          table: {
            name: "orders",
            collection: { ...sales, effective_ancestors: [{ id: "root" }] },
          },
        },
      },
    };

    expect(syncDirtyItemSchema(SERVER_66.features).parse(wire)).toEqual({
      id: 5,
      model: "segmenttest",
      name: "keeps paid orders",
      sync_status: "update",
      collection_id: 3,
      collection: { ...sales, effective_ancestors: [] },
      model_id: null,
    });
  });

  it("places a changed measure test in the collection of its measure's table", () => {
    const sales = { id: 3, name: "Sales", type: null, effective_ancestors: [] };
    const wire = {
      id: 5,
      model: "measuretest",
      name: "sums paid orders",
      sync_status: "update",
      data: {
        name: "sums paid orders",
        measure: { table: { name: "orders", collection: sales } },
      },
    };

    expect(syncDirtyItemSchema(SERVER_66.features).parse(wire)).toEqual({
      id: 5,
      model: "measuretest",
      name: "sums paid orders",
      sync_status: "update",
      collection_id: 3,
      collection: sales,
      model_id: null,
    });
  });

  it.each([
    [
      "its action's own collection",
      (held: object) => ({
        model_id: null,
        model: { collection: { id: "root" } },
        collection: held,
      }),
    ],
    [
      "the collection of its action's model",
      (held: object) => ({ model_id: 8, model: { collection: held }, collection: { id: "root" } }),
    ],
  ])("places a changed action test in %s", (_place, action) => {
    const sales = { id: 3, name: "Sales", type: null, effective_ancestors: [] };
    const wire = {
      id: 5,
      model: "actiontest",
      name: "renames one customer",
      sync_status: "update",
      data: { name: "renames one customer", action: action(sales) },
    };

    expect(syncDirtyItemSchema(SERVER_66.features).parse(wire)).toEqual({
      id: 5,
      model: "actiontest",
      name: "renames one customer",
      sync_status: "update",
      collection_id: 3,
      collection: sales,
      model_id: null,
    });
  });

  it("places a changed action of no model in its own collection", () => {
    const sales = { id: 3, name: "Sales", type: null, effective_ancestors: [] };
    const item = { id: 7, model: "action", name: "Rename customer", sync_status: "update" };
    const row = {
      name: item.name,
      model_id: null,
      model: { collection: { id: "root" } },
      collection: sales,
    };

    expect(syncDirtyItemSchema(SERVER_66.features).parse({ ...item, data: row })).toEqual({
      ...item,
      collection_id: 3,
      collection: sales,
      model_id: null,
    });
  });

  it.each([
    ["card, whose row carries no segment", "card", { collection: { id: "root" } }],
    ["segment test, whose segment is null", "segmenttest", { segment: null }],
    ["measure test, whose measure is null", "measuretest", { measure: null }],
    ["action test, whose action is null", "actiontest", { action: null }],
    ["action test, whose row carries no action", "actiontest", {}],
  ])("places in no collection a changed %s", (_, model, row) => {
    const item = { id: 5, model, name: "paid orders", sync_status: "update" };

    expect(
      syncDirtyItemSchema(SERVER_66.features).parse({ ...item, data: { name: item.name, ...row } }),
    ).toEqual({ ...item, collection_id: null, collection: null, model_id: null });
  });
});
