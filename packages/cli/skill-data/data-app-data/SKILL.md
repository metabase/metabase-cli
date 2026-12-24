---
name: data-app-data
description: Give a Metabase data app its data — its questions, as YAML files and as `defineQuery` exports in `src/metabase.queries.ts`, which `mb data-app generate-queries` writes one from the other, the Library's schema from `mb data-app generate-schema` where the server has one, and the `useMetabaseQuery` and `useMetabaseQueryObject` hooks that run them, with runtime filter clauses, sorting and aggregation. Triggers — "show revenue by month in my data app", "list customers in the app", "add a KPI", "a chart of orders by category", "regenerate the queries", "regenerate the schema". Creating and releasing the app is `data-app`; filter controls are `data-app-filters`; writes are `data-app-actions`; chart choice and sizing are `data-app-ui`.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataApps]
---

# Data in a data app

Before changing an existing app, pass the checks in `data-app`, _An existing project_: the template's config and factory, React 19, and the SDK tag.

<!-- requires: dataAppSchemaGeneration -->

A data app runs only the questions and actions it defines; its viewers can read nothing else. So every piece of data starts in its source:

1. Fetch `src/metabase.schema.ts` (below).
2. Define a question in `src/metabase.queries.ts` (below) or an action in `src/metabase.actions.ts` (`data-app-actions`).
3. Pass the export to a hook. The dev preview runs it at once; Metabase runs it once the app is released (`data-app`, _Release_).

## Sources: the semantic layer only

An app reads only what the user curated in the Library, and `src/metabase.schema.ts` holds exactly that. Metabase refuses a question that breaks these rules:

- **Tables published to the Library**, and nothing else: the source table, every table reached through a foreign key column, and the tables behind its segments and measures.
- **Metrics in the Library**, as aggregations, and the segments and measures of published tables. Prefer one that matches the concept over rebuilding it with filters and thresholds of your own.
- **No other question as a source** — not one of the app's own, a model or a metric. Every question starts from a published table.
- **One stage of MBQL**, never native SQL, with no explicit joins and no custom columns: reach another table through a foreign key column, and compute in the app, though Metabase can't draw a value computed there (`data-app-ui`).

When the app needs a table or metric the Library lacks, stop: name what's missing and ask the user to publish the table or move the metric into the Library. Don't publish it yourself unless the user says to, and never work around the gap with an unpublished table, a copy of the data, or SQL.

## `src/metabase.schema.ts`

```bash
cd <repo> && mb data-app generate-schema <slug> --profile <name>
```

From the repository root, this writes `data_apps/<slug>/src/metabase.schema.ts`: the Library's published tables with their fields, segments and measures, and the Library's metrics, each keyed by its camelCased name, with its numeric ID. Fetch it again after the user publishes a table or changes its metadata, then `npm run typecheck`, which catches code still using a renamed or removed table, metric or field. Never edit the file.

The numeric IDs are that instance's, so the dev preview runs against it alone; a production build runs each question by its `entityId` instead, on every instance the app is imported to.

The file runs to thousands of lines. Every table, field, segment, measure and metric opens with a one-line `/* metadata: {...} */` comment holding its description, display name and types; the line after it names its kind. Find what a question needs in two steps:

1. List every table, segment, measure and metric, with its line number, key and metadata, segments and measures under their table:

   ```bash
   grep -n -B2 -E 'type: "(table|segment|measure|metric)"' src/metabase.schema.ts
   ```

   Choose the definitions from this list. A table or metric listed as `export const <name> = {` is its own export: import the ones the app uses by that name (`import { orders, revenue } from "./metabase.schema"`), and reach a table's segments and measures as `orders.segments.<key>` and `orders.measures.<key>`. The bundle then holds only what the app imports, while `schema`, which the file also exports, holds every table and metric: never import it. A file whose tables and metrics are listed without `export const` (`orders: {`) exports only `schema`: there, write `schema.tables.<table>` and `schema.metrics.<key>` wherever the examples below import a table or metric by name.

2. Read each table or metric the question uses from its line to the next line in the list: a table's fields, each with its metadata line, or a metric's dimensions.

## Know the data first

- Before planning, read each table once with a read-only `mb query` of MBQL, its field ids from `src/metabase.schema.ts`: each date column's `min` and `max`, and each name column's `distinct` against `count`. The read is for planning only (which grain fits the span, which names repeat, which tables are empty); the app reads its own dates live, from a question for the date column's `max` (`data-app-filters`, _Date ranges_).
- Anchor every window to the data's last date with `completeWindow` from `src/kit/periods.ts`, never to today: the data may end months ago, and `time-interval` or "last 30 days" then returns nothing.
- When the data stops before today, treat its last date as today: count an age, a lateness or a status such as "not started" from that date, never from the clock.
- Trends start and end at complete periods: a partial first or last month plots as a cliff.
- When names repeat (`distinct` below `count`), break out and list by id, and show a second identifier beside the name (city, region).
- A headline number and the breakdown under it come from the same question or the same filters, so they reconcile.
- A KPI that comes back `null` is a query to fix, not a "–" to ship.
- Show values with `src/kit/format.ts` (`formatMoney`, `formatNumber`, `formatPercent`, `formatSigned`, `formatDay`, `formatWindow`), so an empty value reads `–` everywhere. They write US English, and money in US dollars.

## Questions

`src/metabase.queries.ts` holds one export per question:

```ts
import {
  aggregations,
  breakout,
  defineQuery,
  orderBy,
} from "@metabase/embedding-sdk-react/data-app";

import { orders, reviews } from "./metabase.schema";

export const revenueByMonth = defineQuery({
  entityId: "Vh3kq0wYc8TnS2aJm1LxR",
  source: orders,
  aggregations: [aggregations.sum(orders.fields.total, { name: "revenue" })],
  breakouts: [breakout(orders.fields.createdAt, { unit: "month" })],
});

export const latestReviews = defineQuery({
  entityId: "pW9dE4uNq7Zb1fGhK3sTy",
  source: reviews,
  orderBys: [orderBy(reviews.fields.createdAt, "desc")],
  limit: 20,
});
```

- `source` is a table of `src/metabase.schema.ts`; `aggregations`, `breakouts`, `filters`, `orderBys`, `limit` and `fields` (the columns to keep) take its fields, its segments and measures, and the file's metrics as aggregations (`aggregations: [revenue]`). A field that isn't the table's, or an operator its type doesn't take, fails to compile.
- Another table's field comes through a foreign key of `source`, a field whose metadata line says `"semanticType": "type/FK"`: pass the other table's field without its `tableId`, with the key's `fieldId` as `sourceFieldId`. Passed whole, it fails to run ("must belong to source table").

  ```ts
  const { tableId: _categoryTable, ...category } = products.fields.category;
  const productCategory = { ...category, sourceFieldId: orders.fields.productId.fieldId };
  ```

- The export's name is the question's name in Metabase, as written (`customerList`).
- Each `entityId` comes from `mb nano-id` (`mb nano-id --count <n>` for several), never invented or copied. Keep an export's `entityId` when you edit it: a new one replaces the question with another.

Plan the questions from what the app shows and picks from — each chart, KPI, table and filter option list needs one, and several panels may share one. Each takes one of two shapes:

- **Aggregated**, when the breakdown is fixed: revenue by month, top products. Runtime clauses can then name only the columns it returns, its breakouts and aggregations.
- **Rows**, when a runtime filter targets a column an aggregation would drop — revenue by month, filtered by product category. The question returns the raw columns (`CREATED_AT`, `TOTAL`, `CATEGORY`), and the hook filters and aggregates them at runtime (_Runtime clauses_). When a Library metric or measure defines the number, never rebuild it from rows: filter an aggregated question instead (_Runtime clauses_).

Also:

- A question filtered at runtime has no `limit` of its own: it would apply before the filters. Put the limit in the hook. A question nothing filters, such as "the 20 latest reviews", keeps its sort and limit.
- To drop a question, delete its export.

A result column's `name` keys the rows and names the column in runtime clauses: a field's `name` in `src/metabase.schema.ts`, in the database's own case (`CREATED_AT` here, `created_at` on Postgres), or an aggregation's — `count`, `sum`, or the `name` you gave it. Never take one from SQL:

- A column reached through a foreign key keeps its own name (`CATEGORY`, not `PRODUCTS__via__PRODUCT_ID__CATEGORY`). Where the result already has a column of that name, it comes back with `_2` added: the product's `NAME` and its category's are `NAME` and `NAME_2`. Only the rows' keys change: a question labels the column itself ("Category → Name").
- A foreign key that Metabase displays as a name returns that name as an extra column: `USER_ID` comes with a `NAME` column whose `displayName` is "User ID". Show `NAME`; filter by `USER_ID`.
- A `Date` column's values arrive as ISO strings: format them with `formatDay(value)`.

<!-- /requires -->

<!-- requires: dataAppGeneratedTypeScript, queryFormConversion, serializationLint -->

A data app runs only the questions in its collection, and its viewers can read nothing else. A question is a YAML file in the repository; the app's TypeScript is generated from it:

1. Write the question's file (_Questions_).
2. Generate `src/metabase.queries.ts` (_Generate_).
3. Pass the export to a hook. The dev preview runs the question from its file at once; Metabase runs it once the app is released (`data-app`, _Release_).

Every command here runs from the repository root, with `--profile <name>`.

## Sources

- A question reads **one table**, in **one stage of MBQL**: no native SQL, no explicit joins (a column reached through a foreign key, `source-field` in `mbql`, is not one), no custom columns, no parameters. Compute in the app, though Metabase can't draw a value computed there (`data-app-ui`).
- Any table of the instance may be the source. A metric, measure or segment the question uses must exist on the instance and be synced, its file in the repository: an import accepts one that isn't, but the instance then never exports again, and `mb serialization lint --folder .` reports it as `missing-entity`. Prefer one that matches the concept over rebuilding it with filters of your own.
- **No other question as a source**, the app's own included.

When the app needs a table, metric, measure or segment the instance lacks or the repository doesn't sync, stop and name what's missing. Never work around the gap with a copy of the data or SQL.

## Questions

Each question is one file in `collections/data_apps/data_app__<slug>/`, the folder beside the collection's own file `data_app__<slug>.yaml` (a dash in the slug is `_` in both names).

1. Write the query as `mb query` runs it, with numeric ids from `mb table list` and `mb table fields`, in a scratch file outside the repository, and probe it: `mb query --file q.json` (`mbql`).
2. Convert it to the form files hold, with names in place of ids: `mb serialization external-query --file q.json`.
3. Write `collections/data_apps/data_app__<slug>/<name>.yaml` with that query:

   ```yaml
   name: Big orders
   entity_id: <from mb nano-id>
   display: table
   collection_id: <`collection` of the app's data_app.yaml>
   visualization_settings: {}
   dataset_query:
     lib/type: mbql/query
     database: Shop
     stages:
       - lib/type: mbql.stage/mbql
         source-table: [Shop, public, orders]
         filters:
           - [">", {}, [field, {}, [Shop, public, orders, total]], 100]
   serdes/meta:
     - model: Card
   ```

4. `mb serialization normalize` fills in the rest and rewrites each file it gets as an export would. Pass each changed app as `--folder <dir> --file <dir>.yaml`, `<dir>` being the app's folder (above; questions need the collection file until the first import), or `--folder collections/data_apps` when the task covers every app, telling the user first. When a file doesn't parse or doesn't match a question's schema (an unknown key, a bad `entity_id`, a malformed query or reference), it rewrites none and exits 1 with Metabase's reason, naming the file. Fix it and run it again. Never hand-edit what it filled in.
5. Generate (_Generate_). Normalize doesn't report a database, table or field that doesn't exist on the instance; `generate-queries` refuses them, naming the file.

- `name` is the question's name in Metabase, and its export: as it is when it's a JavaScript identifier (`ordersByMonth`, `orders_by_month`), and otherwise in camel case (`Big orders` is `bigOrders`). Camel case keeps only ASCII letters and digits, so two names of one app must differ in those, and `generate-queries` refuses, naming the file, a name it makes no JavaScript identifier of: one with none of them, one that starts with a digit (`2026 orders`), a reserved word (`default`, `New!`), and `defineQuery` or `defineAction`, which the generated file imports. Rename the question then.
- Each `entity_id` comes from `mb nano-id` (`mb nano-id --count <n>` for several), never invented or copied. Keep it when you edit a question: a new one replaces the question with another.
- To change a question's query, edit and probe the query with ids, convert it again, and replace the file's `dataset_query`. `mb serialization instance-query` turns a file's query, as JSON, back into one with ids.
- To drop a question, delete its file.

Plan the questions from what the app shows and picks from — each chart, KPI, table and filter option list needs one, and several panels may share one. Each takes one of two shapes:

- **Aggregated**, when the breakdown is fixed: revenue by month, top products. Runtime clauses can then name only the columns it returns, its breakouts and aggregations.
- **Rows**, when a runtime filter targets a column an aggregation would drop — revenue by month, filtered by product category. The question returns the raw columns, and the hook filters and aggregates them at runtime (_Runtime clauses_). When a metric or measure defines the number, never rebuild it from rows: filter an aggregated question instead.

A question filtered at runtime has no `limit` of its own: it would apply before the filters. Put the limit in the hook. A question nothing filters, such as "the 20 latest reviews", keeps its sort and limit.

## Generate

```bash
mb data-app generate-queries <slug> --profile <name>
```

This reads every question file of the app's folder, has the instance resolve each query and name its columns, and writes `data_apps/<slug>/src/metabase.queries.ts`, whole. A question whose database, table or field the instance lacks is refused, with its file. The file:

```text
// Generated from the app's question files by `mb data-app generate-queries <slug>`. Do not edit: change those files and run the command again.
import { defineQuery } from "@metabase/embedding-sdk-react/data-app";

export const bigOrders = defineQuery({
  entityId: "W581AT4-iiR0kb9m-g54U",
  columns: {
    "id": { type: "column", name: "id", displayName: "ID", jsType: "number" },
    "total": { type: "column", name: "total", displayName: "Total", jsType: "number" },
    "created_at": { type: "column", name: "created_at", displayName: "Created At", jsType: "Date" },
  },
});
```

Run it again after every change to a question file, yours or one a `git pull` or an import brings, and after a change to the columns of a table a question reads; then `npm run typecheck` in the app, which catches code still using a renamed or removed question or column. Never edit the file.

`columns` holds the columns the question returns, keyed by `name`, each with the `displayName` Metabase shows for it and a `jsType` of `string`, `number`, `boolean`, `Date` or `unknown`. A column's `name` keys the rows and names the column in runtime clauses: read it from this file, in the database's own case (`CREATED_AT` on H2, `created_at` on Postgres), never from SQL. A `Date` column's values arrive as ISO strings, and its row type is `string | null`: format them through `new Date(value)`.

A column reached through a foreign key keeps its name, plus `_2` when the result already has it: a venue's `name` and its category's are `name` and `name_2`. A foreign key displayed as a name adds that name as a column: show it, filter by the key.

<!-- /requires -->

## Rows: `useMetabaseQuery`

```tsx
import { useMetabaseQuery } from "@metabase/embedding-sdk-react/data-app";
import { revenueByMonth } from "../metabase.queries";

const { data, error, refetch } = useMetabaseQuery(revenueByMonth);
const rows = data?.rows ?? []; // row.CREATED_AT, row.revenue, typed from jsType
```

- Rows are objects keyed by column `name`. Never index them by position or cast them, and guard `null` values.
- `data` is `null` until the first answer, and stays `null` while the query is held back with `enabled: false` — show the before-a-choice state then. Otherwise `isLoading` is true while a run is in flight (it stays false while held back), and `data.rows.length === 0` is empty.
- `error` is `unknown`. A refused or failed query sets it to the response, `{ status, data }`, whose `data` is the server's message or an object with a `message`; anything else is an `Error`. Read it with one helper, which narrows without a cast, and render its message in the panel as it comes:

```ts
export function errorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "data" in error) {
    const { data } = error;
    if (typeof data === "string") {
      return data;
    }
    if (
      typeof data === "object" &&
      data !== null &&
      "message" in data &&
      typeof data.message === "string"
    ) {
      return data.message;
    }
  }
  return error instanceof Error ? error.message : String(error);
}
```

- Call each hook once, in the highest component that needs the data, and pass the result down. Never call a hook in a loop or a condition.

## Charts: `useMetabaseQueryObject`

A chart, KPI or table Metabase can draw renders as an SDK question:

```tsx
import { StaticQuestion, type MetabaseCard } from "@metabase/embedding-sdk-react";
import { useMetabaseQueryObject } from "@metabase/embedding-sdk-react/data-app";
import { useMemo } from "react";

const { query, isLoading, error } = useMetabaseQueryObject(revenueByMonth);
const card = useMemo(() => ({ query, visualization: "line" }) satisfies MetabaseCard, [query]);

// PanelError and Spinner are the app's own components
if (error) return <PanelError error={error} />;
if (isLoading || !query) return <Spinner />;
return <StaticQuestion card={card} height={360} />;
```

- Always pass `visualization`: without one Metabase picks a default, often a table. Which chart, its settings and its size: `data-app-ui`.
- Build `card` with `useMemo` keyed on `query`: a new object re-runs the question.
- Render `error` wherever this hook is used: reading only `query` makes a failed question look like endless loading.

## Runtime clauses

<!-- requires: dataAppSchemaGeneration -->

Both hooks take a second argument: one object with the clauses the UI changes, and `enabled`. They run on top of the question and name its columns. Keep them in a `<Component>.query.ts` file next to the component, so its test mocks the same clauses (`data-app-testing`):

```tsx
import { aggregations, filter, orderBy } from "@metabase/embedding-sdk-react/data-app";

const [start, end] = range; // from DateRangePopover (data-app-filters)
const { query } = useMetabaseQueryObject(orderRows, {
  filters:
    start && end ? [filter({ type: "column", name: "CREATED_AT" }, "between", [start, end])] : [],
  aggregations: [aggregations.sum({ type: "column", name: "TOTAL" }, { name: "revenue" })],
  breakouts: [{ type: "column", name: "CREATED_AT", unit: "month" }],
  orderBys: [orderBy({ type: "column", name: "CREATED_AT" }, "asc")],
});
```

- A column is `{ type: "column", name }` with a result column's `name`, or a table's field (`orders.fields.total`); a wrong name, or an operator its type doesn't take, fails to compile. A date breakout takes a `unit` (`day`, `week`, `month`, `quarter`, `year`).

<!-- /requires -->

<!-- requires: dataAppGeneratedTypeScript, queryFormConversion, serializationLint -->

Both hooks take a second argument: one object with the clauses the UI changes, and `enabled`. They run as a stage on top of the question, so they name the columns it returns. Keep them in a `<Component>.query.ts` file next to the component, so its test mocks the same clauses (`data-app-testing`):

```tsx
import { aggregations, filter, orderBy } from "@metabase/embedding-sdk-react/data-app";

const [start, end] = range; // from DateRangePopover (data-app-filters)
const { query } = useMetabaseQueryObject(orderRows, {
  filters: start && end ? [filter(orderRows.columns.created_at, "between", [start, end])] : [],
  aggregations: [aggregations.sum(orderRows.columns.total, { name: "revenue" })],
  breakouts: [{ type: "column", name: "created_at", unit: "month" }],
  orderBys: [orderBy({ type: "column", name: "created_at" }, "asc")],
  limit: 12,
});
```

- A column is one of the question's `columns` (`orderRows.columns.total`), or `{ type: "column", name }` with a result column's `name`; a wrong name, or an operator its type doesn't take, fails to compile. A date breakout takes a `unit` (`day`, `week`, `month`, `quarter`, `year`).

<!-- /requires -->

| Column type | Operators                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------- |
| string      | `=`, `!=`, `contains`, `does-not-contain`, `starts-with`, `ends-with`, `is-empty`, `not-empty`, `is-null`, `not-null` |
| number      | `=`, `!=`, `>`, `>=`, `<`, `<=`, `between`, `is-null`, `not-null`                                                     |
| date        | `=`, `!=`, `>`, `>=`, `<`, `<=`, `between`, `time-interval`, `is-null`, `not-null`                                    |
| boolean     | `=`, `is-null`, `not-null`                                                                                            |

- `filter(...)` takes one value (`filter(col, "=", 42)`): `filter(col, "=", [a, b])` compiles but is not an IN filter, and several filters AND together. So a filter picks one value or All; for a multi-select, ask the user whether a single choice will do.
- Text operators are case-sensitive, with no option to change it: say so in the search box's placeholder.
<!-- requires: dataAppSchemaGeneration -->
- `time-interval` (`[-30, "day"]`, `[0, "year"]` for this year) is relative to when the query runs, never to the data's last date, so a window counted back from the data takes `between` with `completeWindow` (_Know the data first_). A fixed window belongs in the definition, not the hook.
  <!-- /requires -->
  <!-- requires: dataAppGeneratedTypeScript, queryFormConversion, serializationLint -->
- `time-interval` (`[-30, "day"]`, `[0, "year"]` for this year) is relative to when the query runs, never to the data's last date, so a window counted back from the data takes `between` with `completeWindow` (_Know the data first_). A fixed window belongs in the question's file, not the hook.
<!-- /requires -->
- On a rows question, aggregate with any of `aggregations.count`, `sum`, `avg`, `median`, `min`, `max`, `distinct`, naming each result (`{ name: "revenue" }`) to order or read it by — two unnamed results of one operator collide, and generated names such as `sum_2` aren't stable. Never aggregate an aggregated question at runtime: a sum over its rows is wrong for distinct counts, averages, ratios and levels such as MRR. A runtime filter only picks its rows. So a date filter on it offers presets of whole, complete buckets at the question's own grain (Last month, Last 12 months on a month question), each range from the first bucket's start to the last bucket's start, and no Custom range; a KPI shows one bucket, as `scalar` (a `smartscalar` filtered to one bucket loses its comparison), with no All time. A filter on a column needs a question broken out by that column too; its All is no clause when the panel shows that column (a series per value), and otherwise a second question without that breakout, both hooks called and switched with `enabled`. When a request needs more, say so.
- A sort the user picks: map each choice to a column explicitly (`{ revenue: "revenue", orders: "order_count" }`) rather than passing the user's value through.
- `enabled: false` holds the query back, for example until the user picks an item.
- Write the arrays inline (spreads are fine): the hooks compare by content, so a new array per render doesn't refetch. A clauses object built outside the call needs `as const`, or `aggregations` loses the tuple type `breakouts` need; a shared `ReturnType<typeof filter>[]` built with `push` breaks the operator types the same way.

The controls that feed these clauses are `data-app-filters`. When the data is in place, release the app (`data-app`, _Release_).
