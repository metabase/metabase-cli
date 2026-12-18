import { z } from "zod";

import { CardQueryResult } from "@metabase/client/domain/card";
import { CompiledQuery, QueryMetadata } from "@metabase/client/domain/dataset";
import { DatasetQuery } from "@metabase/client/domain/query";
import { ConfigError, type MetabaseError } from "@metabase/client/errors";
import {
  BAD_REQUEST_STATUS,
  chainRequestFailure,
  FORBIDDEN_STATUS,
  HttpError,
  INTERNAL_SERVER_ERROR_STATUS,
} from "@metabase/client/http/errors";

import {
  assertNotLegacyEnvelopeWrappingMbql5,
  isMbql5Query,
  validateQuery,
  ValidationOutcome,
} from "../core/schema/validate";
import { nativeQuery, sqlToRun } from "../core/sql-query";
import { formatQueryResult } from "../output/query-result";
import { renderItem, renderSummary, serializeJson, writeJson } from "../output/render";
import { pipeToStdout } from "../output/stream";
import { cardQueryView } from "../output/views/card";
import { compiledQueryView, queryMetadataView } from "../output/views/dataset";
import { readJsonBody } from "../runtime/body";
import { pathArg } from "../runtime/citty";
import { CodedConfigError } from "../runtime/coded-config-error";
import { readInput } from "../runtime/input";
import { bodyInputFlags } from "./body-flags";
import { assertStreamedOutput, STREAM_DETAILS } from "./export-flags";
import { connectionFlags, outputFlags, profileFlag } from "./flags";
import { queryModeFlags, resolveQueryMode } from "./query-mode";
import { featureMention } from "../runtime/command-help";
import {
  type QuerySource,
  resolveQuerySource,
  type SqlInput,
  sqlSourceFlags,
} from "./query-source";
import { defineMetabaseCommand } from "./runtime";
import { QUERY_DOCUMENTS, skipValidateFlag } from "./validate-query";

const QueryBody = z.unknown();

const QueryDryRunOutcome = ValidationOutcome.extend({
  sql: z.string().nullable().describe("The compiled native query; null when it did not compile"),
});
type QueryDryRunOutcome = z.infer<typeof QueryDryRunOutcome>;

const QueryOutput = z.union([CardQueryResult, QueryDryRunOutcome, CompiledQuery, QueryMetadata]);

// A compile never touches the warehouse, and the server answers query problems (a missing table,
// an unfilled template tag) with 500 as well as 400, so both are reported against the body.
const COMPILE_REJECTION_STATUSES: ReadonlySet<number> = new Set([
  BAD_REQUEST_STATUS,
  INTERNAL_SERVER_ERROR_STATUS,
]);

// The server's message names no location in the body, so it points at the whole query.
const WHOLE_QUERY_POINTER = "";

const VALIDATION_HINT = " — fix them, or pass --skip-validate to send anyway";

interface PreflightOptions {
  readonly skip: boolean;
  readonly dryRun: boolean;
}

export default defineMetabaseCommand({
  meta: {
    name: "query",
    description: "Run, compile, or inspect an ad-hoc MBQL or native query",
  },
  details: [
    'Reads a JSON query body from --body, --file, or stdin and runs it. MBQL 5 is Metabase\'s structured query format, shaped {"lib/type": "mbql/query", "database": <database id>, "stages": [{"lib/type": "mbql.stage/mbql", "source-table": <table id>, "aggregation": [["count", {}]]}]} with ids from `mb database list` and `mb table list`; it is checked against a bundled JSON Schema before sending, and `mb schema query` prints that schema. With --db-id the input is SQL instead, from --sql or --file, or from stdin when neither is given; --sql with --file is refused, and stdin piped beside either is not read. The CLI builds {"lib/type": "mbql/query", "database": <--db-id>, "stages": [{"lib/type": "mbql.stage/native", "native": <the SQL>}]} from the SQL and sends that query down the path a JSON body takes, in every mode. A query with {{…}} template tags needs the JSON body. --dry-run checks the body without running it: the local schema check, then the server compiles it to native SQL without touching the warehouse. It prints {ok, errors:[{path, message}], sql} and exits 0 when the query compiled, 2 when either check rejected it. Legacy MBQL 4 and legacy native bodies skip the local check. --compile prints the native query the server compiles the body to,',
    `--metadata the databases, tables, source cards, fields and snippets the body touches (a source card under cards on a server with ${featureMention("queryMetadataSourceCards")}, as a card__<id> table in tables elsewhere), and --export-format streams the rows as csv, json or xlsx; the three are mutually exclusive with each other and with --dry-run.`,
    "An export takes its column formatting and pivot layout from --visualization-settings, since an ad-hoc query has no card to read them from: --pivot-results needs their pivot_table.column_split. It refuses --full, --fields and --max-bytes.",
    STREAM_DETAILS,
    'An MBQL 5 query inside a legacy `{"type": "query", "query": …}` envelope is refused before sending, and --dry-run refuses --skip-validate.',
    "--compile and --dry-run need native query permission on the database and access to every table and card read, or the server refuses with 403 (exit 1). Other exits: 2 for a bad flag or a body with neither `lib/type` nor `type`, 1 for a server error once the local check passed.",
  ].join(" "),
  docs: [
    'A local error\'s `path` is a JSON Pointer into the body, and a server rejection is one error with `path` `""`. `--compile` prints `{query, params}`, plus `collection` for a document database; `params` is null for a SQL driver, which inlines them. Text `--compile` prints the query alone.',
    "An export is capped at the server's download row limit; with it, `--json` and `--format` set only an error's shape. A run caps an unaggregated query at the server's row limit, which `--compile` doesn't show. `--metadata` covers the source table, the tables its foreign keys reach and the fields of template tags and snippets; with `--full` most exceed the default `--max-bytes`.",
    "The `create` and `update` commands of [card](card.md), [transform](transform.md), [measure](measure.md), [segment](segment.md) and [data-action](data-action.md) run the same check on the query in their body: a card's or data action's `dataset_query`, a transform's `source.query` (when `source.type` is `\"query\"`), and a measure's or segment's `definition`. A failure exits 2 the same way, and each command takes `--skip-validate`. Legacy MBQL 4 queries and Python transform sources aren't checked.",
  ].join("\n\n"),
  skills: [
    { skill: "mbql", purpose: "body shape, clause rules, and the dry-run loop" },
    { skill: "native-sql", purpose: "native SQL bodies and their template tags" },
  ],
  requires: ["dataset.exportQuery", "dataset.native", "dataset.query", "dataset.queryMetadata"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    file: pathArg({
      type: "string",
      description: "Path to JSON body file; with --db-id, a SQL file",
    }),
    ...sqlSourceFlags,
    ...queryModeFlags,
    ...skipValidateFlag,
  },
  inputDocuments: QUERY_DOCUMENTS,
  outputSchema: QueryOutput,
  examples: [
    "mb schema query",
    "cat q.json | mb query --dry-run",
    "mb query --file q.json",
    "mb query --file q.json --compile",
    "mb query --file q.json --compile --no-pretty --format text",
    "mb query --file q.json --metadata --json",
    "mb query --file q.json --export-format csv > rows.csv",
    'mb query --file pivot.json --export-format xlsx --pivot-results --visualization-settings \'{"pivot_table.column_split":{"rows":["category"],"columns":["status"],"values":["count"]}}\' > pivot.xlsx',
    "mb query --file q.json --skip-validate",
    'mb query --sql "select count(*) from orders" --db-id 1',
    "mb query --file report.sql --db-id 1",
    "cat report.sql | mb query --db-id 1 --export-format csv > out.csv",
  ],
  async run({ args, ctx, getClient }) {
    const mode = resolveQueryMode(args);
    const skip = args["skip-validate"] === true;
    if (mode.kind === "dry-run" && skip) {
      throw new CodedConfigError(
        "usage.conflicting-flags",
        "--skip-validate cannot be combined with --dry-run",
      );
    }
    if (mode.kind === "export") {
      assertStreamedOutput(ctx);
    }
    const source = resolveQuerySource(args);

    if (mode.kind === "dry-run") {
      const query = await readQuery(source, { skip: false, dryRun: true });
      const client = await getClient();
      const outcome = await client.dataset.native(query).then(compiledOutcome, rejectedOutcome);
      writeJson(outcome);
      if (!outcome.ok) {
        throw new ConfigError(`server validation failed: ${outcome.errors.length} error(s)`);
      }
      return;
    }

    const datasetQuery = await readQuery(source, { skip, dryRun: false });
    const client = await getClient();

    if (mode.kind === "run") {
      const queryResult = await client.dataset.query(datasetQuery);
      renderSummary(queryResult, cardQueryView, () => formatQueryResult(queryResult), ctx);
      return;
    }

    switch (mode.kind) {
      case "compile": {
        const compiled = await client.dataset
          .native(datasetQuery, { pretty: mode.pretty })
          .catch(refusedCompile);
        renderSummary(compiled, compiledQueryView, () => formatCompiledQuery(compiled), ctx);
        return;
      }
      case "metadata": {
        const metadata = await client.dataset.queryMetadata(datasetQuery);
        renderItem(metadata, queryMetadataView, ctx);
        return;
      }
      case "export": {
        const stream = await client.dataset.exportQuery(mode.format, {
          query: datasetQuery,
          ...mode.params,
        });
        await pipeToStdout(stream);
        return;
      }
    }
  },
});

function notCompiled(local: ValidationOutcome): QueryDryRunOutcome {
  return { ...local, sql: null };
}

function compiledOutcome(compiled: CompiledQuery): QueryDryRunOutcome {
  return { ok: true, errors: [], sql: formatCompiledQuery(compiled) };
}

function rejectedOutcome(error: unknown): QueryDryRunOutcome {
  if (!(error instanceof HttpError)) {
    throw error;
  }
  if (error.status === FORBIDDEN_STATUS) {
    throw compilePermissionFailure(error);
  }
  if (!COMPILE_REJECTION_STATUSES.has(error.status)) {
    throw error;
  }
  return { ok: false, errors: [{ path: WHOLE_QUERY_POINTER, message: error.message }], sql: null };
}

function refusedCompile(error: unknown): never {
  if (error instanceof HttpError && error.status === FORBIDDEN_STATUS) {
    throw compilePermissionFailure(error);
  }
  throw error;
}

// A permission failure names only the query, so the refusal says which grants a compile checks.
function compilePermissionFailure(error: HttpError): MetabaseError {
  return chainRequestFailure(
    error,
    `the server refused to compile the query; compiling needs native query permission on its database and access to every table and card it reads: ${error.message}`,
  );
}

// Held to the query shape after the pre-flight rather than as it is read, so a body that is no query
// is a usage error in every mode, as the pre-flight's own refusals are.
async function readQuery(source: QuerySource, options: PreflightOptions): Promise<DatasetQuery> {
  const body = await readQueryBody(source);
  preflightQuery(body, options);
  return DatasetQuery.parse(body);
}

async function readQueryBody(source: QuerySource): Promise<unknown> {
  if (source.kind === "body") {
    return await readJsonBody(source.sources, QueryBody);
  }
  return nativeQuery(source.databaseId, await readSql(source.input));
}

async function readSql(input: SqlInput): Promise<string> {
  if (input.kind === "inline") {
    return input.text;
  }
  const file = input.kind === "file" ? input.path : undefined;
  return sqlToRun(input, await readInput({ file, required: false }));
}

function preflightQuery(body: unknown, options: PreflightOptions): void {
  if (options.skip) {
    return;
  }
  assertNotLegacyEnvelopeWrappingMbql5(body, { contextLabel: "query", bodyNoun: "the body" });
  if (!isMbql5Query(body)) {
    return;
  }
  const outcome = validateQuery(body);
  if (outcome.ok) {
    return;
  }
  writeJson(options.dryRun ? notCompiled(outcome) : outcome);
  const hint = options.dryRun ? "" : VALIDATION_HINT;
  throw new ConfigError(`validation failed: ${outcome.errors.length} error(s)${hint}`);
}

// The bare query composes in a shell (`SQL=$(mb query --compile --format text)`); a document
// driver's stage list has no text form, so it prints as JSON.
function formatCompiledQuery(compiled: CompiledQuery): string {
  return typeof compiled.query === "string" ? compiled.query : serializeJson(compiled.query, false);
}
