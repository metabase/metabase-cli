import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { Card, type CardCreateInput } from "@metabase/client/domain/card";
import { LintReport } from "@metabase/client/domain/lint";
import { parseJson } from "@metabase/client/json";

import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import { requirementFailure, requireServer, requireServerWithout } from "./server-gate";

const DOWNGRADE_REMEDY = "Or install an `@metabase/cli` release that targets this server.";
const FORBIDDEN_MESSAGE = "You don't have permissions to do that.";
const SOURCE_NAME = "Lint source";
const DEPENDENT_NAME = "Lint dependent";
const NATIVE_NAME = "Lint native";
// A column the orders table has and the products table does not, so pointing the source at products
// breaks a dependent that reads it.
const ORDERS_ONLY_COLUMN = "total_cents";
// A table no schema of the warehouse holds, so the parser resolves it to nothing.
const UNKNOWN_TABLE = "orderz";

const PASSED_REPORT = {
  status: "passed",
  summary: { errors: 0, warnings: 0, entities: 0 },
  entities: {},
  rules: {},
  results: [],
};

const MISSING_COLUMN_RULE = {
  severity: "error",
  description: "A query reads a column its source does not have.",
};
const MISSING_TABLE_ALIAS_RULE = {
  severity: "error",
  description: "Native SQL names a table that matches no table Metabase knows.",
};

const skipReason = requireServer("lint › lint e2e against the EE lint endpoint", ["lintReport"]);
const unsupportedSkipReason = requireServerWithout("lint › server without the lint endpoint", [
  "lintReport",
]);
const lintGap = requirementFailure(["lintReport"]);

function liveRefusal(): string {
  if (lintGap === null) {
    throw new Error("this lane runs only on a server without the lint endpoint");
  }
  return lintGap.reason === "version-too-old"
    ? `${lintGap.detail}\n${DOWNGRADE_REMEDY}`
    : lintGap.detail;
}

function tableQuery(tableId: number) {
  return {
    "lib/type": "mbql/query",
    database: SEEDED.warehouseDbId,
    stages: [{ "lib/type": "mbql.stage/mbql", "source-table": tableId }],
  };
}

interface IdentifiedCard {
  id: number;
  entity_id: string;
}

interface BrokenDependent {
  source: IdentifiedCard;
  dependent: IdentifiedCard;
}

type LintCardInput = Pick<CardCreateInput, "name" | "dataset_query">;

interface MbOptions {
  stdin?: string;
  apiKey?: string;
}

let bootstrap: E2EBootstrap;
const tempDirs: string[] = [];

async function loadBootstrap(): Promise<void> {
  bootstrap = await readBootstrap();
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
});

async function mb(args: string[], { apiKey = bootstrap.adminApiKey, ...input }: MbOptions = {}) {
  const configHome = await mkTempConfigHome();
  tempDirs.push(configHome);
  return runCli({
    args,
    configHome,
    env: { MB_URL: bootstrap.baseUrl, MB_API_KEY: apiKey },
    ...input,
  });
}

function cardEntity(card: IdentifiedCard, name: string) {
  return {
    id: card.id,
    type: "card",
    data: { name, collection_id: SEEDED.defaultCollectionId },
  };
}

describe.skipIf(skipReason !== null)("lint e2e", () => {
  beforeAll(loadBootstrap);

  async function createCard(body: LintCardInput): Promise<IdentifiedCard> {
    const created = await mb(["card", "create", "--json", "--full"], {
      stdin: JSON.stringify({
        display: "table",
        visualization_settings: {},
        collection_id: SEEDED.defaultCollectionId,
        ...body,
      }),
    });
    expect(created.exitCode, created.stderr).toBe(0);
    const { id, entity_id } = parseJson(created.stdout, Card);
    if (entity_id === null) {
      throw new Error(`card ${id} has no entity_id`);
    }
    return { id, entity_id };
  }

  // A question on the orders table and a second one that filters it on a column only orders has, then
  // the first pointed at products: the second is broken, and the first is the cause. The source is a
  // question because patches of one major differ on whether a model with no tests draws a warning.
  async function breakDependentOfQuestion(): Promise<BrokenDependent> {
    const source = await createCard({
      name: SOURCE_NAME,
      dataset_query: tableQuery(SEEDED.tables.orders),
    });
    const dependent = await createCard({
      name: DEPENDENT_NAME,
      dataset_query: {
        "lib/type": "mbql/query",
        database: SEEDED.warehouseDbId,
        stages: [
          {
            "lib/type": "mbql.stage/mbql",
            "source-card": source.id,
            filters: [
              [">", {}, ["field", { "base-type": "type/BigInteger" }, ORDERS_ONLY_COLUMN], 100],
            ],
          },
        ],
      },
    });
    const broken = await mb(["card", "update", String(source.id), "--json"], {
      stdin: JSON.stringify({ dataset_query: tableQuery(SEEDED.tables.products) }),
    });
    expect(broken.exitCode, broken.stderr).toBe(0);
    return { source, dependent };
  }

  it("passes with an empty report on the restored snapshot", async () => {
    const result = await mb(["lint", "--json"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, LintReport)).toEqual(PASSED_REPORT);
  });

  it("fails on a question its source no longer satisfies, naming the source as the cause", async () => {
    const { source, dependent } = await breakDependentOfQuestion();

    const result = await mb(["lint", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(cliErrorCategory(result.stderr)).toBe("failed");
    expect(cliErrorMessage(result.stderr)).toBe("lint failed: 1 error");
    expect(parseJson(result.stdout, LintReport)).toEqual({
      status: "failed",
      summary: { errors: 1, warnings: 0, entities: 1 },
      entities: {
        [dependent.entity_id]: cardEntity(dependent, DEPENDENT_NAME),
      },
      rules: { "missing-column": MISSING_COLUMN_RULE },
      results: [
        {
          rule_id: "missing-column",
          entity_id: dependent.entity_id,
          message: `Column ${ORDERS_ONLY_COLUMN} is not on card "${SOURCE_NAME}"`,
          detail: ORDERS_ONLY_COLUMN,
          cause: { type: "card", id: source.id, entity_id: source.entity_id, name: SOURCE_NAME },
        },
      ],
    });
  });

  it("fails on native SQL reading an unknown table, with no cause to trace it to", async () => {
    const native = await createCard({
      name: NATIVE_NAME,
      dataset_query: {
        "lib/type": "mbql/query",
        database: SEEDED.warehouseDbId,
        stages: [{ "lib/type": "mbql.stage/native", native: `SELECT * FROM ${UNKNOWN_TABLE}` }],
      },
    });

    const result = await mb(["lint", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(parseJson(result.stdout, LintReport)).toEqual({
      status: "failed",
      summary: { errors: 1, warnings: 0, entities: 1 },
      entities: {
        [native.entity_id]: cardEntity(native, NATIVE_NAME),
      },
      rules: { "missing-table-alias": MISSING_TABLE_ALIAS_RULE },
      results: [
        {
          rule_id: "missing-table-alias",
          entity_id: native.entity_id,
          message: `Native SQL reads ${UNKNOWN_TABLE}, which no known table matches`,
          detail: UNKNOWN_TABLE,
          cause: null,
        },
      ],
    });
  });

  it("writes the report as text under --format text", async () => {
    const { dependent } = await breakDependentOfQuestion();

    const result = await mb(["lint", "--format", "text"]);

    expect(result.exitCode).toBe(1);
    // execa strips the final newline from stdout.
    expect(result.stdout).toBe(
      [
        `✗ card "${DEPENDENT_NAME}" ${dependent.entity_id}`,
        `    missing-column  Column ${ORDERS_ONLY_COLUMN} is not on card "${SOURCE_NAME}"`,
        "FAILED  1 error in 1 entity",
      ].join("\n"),
    );
  });

  it("withholds a failed report over --max-bytes and still exits 1", async () => {
    await breakDependentOfQuestion();

    const result = await mb(["lint", "--json", "--max-bytes", "10"]);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(cliErrorCategory(result.stderr)).toBe("failed");
    expect(cliErrorMessage(result.stderr)).toContain(
      "over the 10-byte --max-bytes cap; narrow with --fields or raise the cap with --max-bytes <n>",
    );
  });

  it("narrows the report to the fields asked for", async () => {
    const result = await mb(["lint", "--json", "--fields", "status,summary"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, LintReport.pick({ status: true, summary: true }))).toEqual({
      status: PASSED_REPORT.status,
      summary: PASSED_REPORT.summary,
    });
  });

  it("is refused for a key that is not an admin's", async () => {
    const result = await mb(["lint", "--json"], { apiKey: bootstrap.limitedApiKey });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(cliErrorMessage(result.stderr)).toContain(FORBIDDEN_MESSAGE);
  });
});

describe.skipIf(unsupportedSkipReason !== null)("lint e2e on a server without the endpoint", () => {
  beforeAll(loadBootstrap);

  it("explains the refusal with the server's own answer and exits 2", async () => {
    const result = await mb(["lint", "--json"]);

    expect(result.exitCode).toBe(2);
    expect(cliErrorCategory(result.stderr)).toBe("capability");
    expect(cliErrorMessage(result.stderr)).toBe(liveRefusal());
  });
});
