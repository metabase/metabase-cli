import { assert, beforeAll, describe, expect, it } from "vitest";

import { CardCompact } from "@metabase/client/domain/card";
import { DataApp } from "@metabase/client/domain/data-app";
import { DataTestCompact } from "@metabase/client/domain/data-test";
import { parseJson } from "@metabase/client/json";
import type { z } from "zod";

import { TestCoverageEnvelope } from "../../packages/cli/src/commands/test/coverage";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { runCliAsAdmin, type RunCliResult } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import { requireSeeded, requireServer } from "./server-gate";
import { waitFor } from "./wait-for";

const LANE = "test › coverage";

const skipReason =
  requireServer(LANE, ["dataApps", "dataAppDependencyGraph", "dataTestRuns", "cardTests"]) ??
  requireSeeded(
    LANE,
    SEEDED.dataAppSlug !== null,
    "the bootstrap seeded no data app: the license grants no serialization import",
  );

// The graph takes the app's new card once the dependency analysis has run.
const ANALYSIS_POLL = { intervalMs: 1_000, timeoutMs: 60_000 };

const QUESTION_NAME = "Coverage fixture orders";
const TEST_NAME = "every order has an id";

// A card in a data app's collection must be a question reading one table.
function ordersQuestion(collectionId: number): object {
  return {
    name: QUESTION_NAME,
    type: "question",
    display: "table",
    visualization_settings: {},
    collection_id: collectionId,
    dataset_query: {
      type: "query",
      database: SEEDED.warehouseDbId,
      query: { "source-table": SEEDED.tables.orders },
    },
  };
}

// The input reads the warehouse's own orders, so it carries every column the question reads.
const ORDERS_HAVE_IDS_TEST = {
  name: TEST_NAME,
  inputs: [
    {
      table: { schema: "public", name: "orders" },
      format: "sql",
      sql: "SELECT * FROM public.orders",
    },
  ],
  expectations: [
    {
      type: "empty",
      name: "no order without an id",
      sql: "SELECT * FROM {{output}} WHERE id IS NULL",
    },
  ],
};

describe.skipIf(skipReason !== null)("test coverage e2e", () => {
  let bootstrap: E2EBootstrap;
  let slug: string;

  beforeAll(async () => {
    bootstrap = await readBootstrap();
    assert(SEEDED.dataAppSlug !== null, "the gate admits only a seeded data app");
    slug = SEEDED.dataAppSlug;
  });

  function mb(args: string[], stdin?: string): Promise<RunCliResult> {
    return runCliAsAdmin(bootstrap, args, stdin);
  }

  async function ok(args: string[], stdin?: string): Promise<string> {
    const result = await mb(args, stdin);
    expect(result.exitCode, result.stderr).toBe(0);
    return result.stdout;
  }

  async function coverage(root: string): Promise<z.infer<typeof TestCoverageEnvelope>> {
    return parseJson(await ok(["test", "coverage", "--id", root, "--json"]), TestCoverageEnvelope);
  }

  it("reports a question in the app's collection as uncovered, then as passing once its test has run, from the app and from the card", async () => {
    const app = parseJson(await ok(["data-app", "get", slug, "--json", "--full"]), DataApp);
    const card = parseJson(
      await ok(
        ["card", "create", "--json"],
        JSON.stringify(ordersQuestion(app.resource_collection_id)),
      ),
      CardCompact,
    );
    const entity = {
      ref: `card:${card.id}`,
      type: "card",
      kind: "question",
      id: card.id,
      name: QUESTION_NAME,
    };

    const appRoot = `data-app:${app.id}`;
    const before = await waitFor(
      `the dependency analysis to put card ${card.id} in data app ${slug}'s coverage`,
      () => coverage(appRoot),
      (report) => report.data.length > 0,
      ANALYSIS_POLL,
    );

    const scope = { type: "data-app", id: app.id, name: app.name, slug };
    const page = { returned: 1, offset: 0, total: 1, has_more: false, next_offset: null };
    expect(before).toEqual({
      ...page,
      scope,
      summary: {
        entities: { total: 1, covered: 0, uncovered: 1, passing: 0, failing: 0, unrun: 0 },
        tests: { total: 0, passed: 0, failed: 0, error: 0, timeout: 0, started: 0, "never-run": 0 },
        by_kind: { question: { entities: 1, covered: 0, tests: 0 } },
      },
      data: [{ ...entity, status: "uncovered", test_count: 0, tests: [] }],
    });

    const test = parseJson(
      await ok(
        ["test", "create", "--id", `card:${card.id}`, "--json"],
        JSON.stringify(ORDERS_HAVE_IDS_TEST),
      ),
      DataTestCompact,
    );
    await ok(["test", "run", "--id", `card-test:${test.id}`, "--json"]);

    const passingRow = {
      ...entity,
      status: "passing",
      test_count: 1,
      tests: [
        {
          ref: `card-test:${test.id}`,
          id: test.id,
          name: TEST_NAME,
          status: "passed",
          last_run_id: expect.any(Number),
          last_run_at: expect.any(String),
        },
      ],
    };
    const passingSummary = {
      entities: { total: 1, covered: 1, uncovered: 0, passing: 1, failing: 0, unrun: 0 },
      tests: { total: 1, passed: 1, failed: 0, error: 0, timeout: 0, started: 0, "never-run": 0 },
      by_kind: { question: { entities: 1, covered: 1, tests: 1 } },
    };
    expect(await coverage(appRoot)).toEqual({
      ...page,
      scope,
      summary: passingSummary,
      data: [passingRow],
    });
    expect(await coverage(`card:${card.id}`)).toEqual({
      ...page,
      scope: { type: "card", id: card.id, name: QUESTION_NAME },
      summary: passingSummary,
      data: [passingRow],
    });
  });
});
