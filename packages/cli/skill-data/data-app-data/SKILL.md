---
name: data-app-data
description: Give a Metabase data app its data — questions as YAML files in the app's collection folder, written from a probed MBQL query with `mb serialization external-query` and `mb serialization normalize`, `src/metabase.queries.ts` generated from them by `mb data-app generate-queries`, and the `useMetabaseQuery` and `useMetabaseQueryObject` hooks that run them, with runtime filter clauses, sorting and aggregation. Triggers — "show revenue by month in my data app", "list customers in the app", "add a KPI", "a chart of orders by category", "regenerate the queries". Creating and releasing the app is `data-app`; filter controls are `data-app-filters`; writes are `data-app-actions`; chart choice and sizing are `data-app-ui`.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataApps, dataAppGeneratedTypeScript, queryFormConversion, serializationLint]
---

# Data in a data app

Before changing an existing app, pass the checks in `data-app`, _An existing project_: the template's config and factory, React 19, and the SDK tag.

A data app runs only the questions in its collection, and its viewers can read nothing else. A question is a YAML file in the repository; the app's TypeScript is generated from it:

1. Write the question's file (_Questions_).
2. Generate `src/metabase.queries.ts` (_Generate_).
3. Pass the export to a hook. The dev preview runs the question from its file at once; Metabase runs it once the app is released (`data-app`, _Release_).

Every command here runs from the repository root, with `--profile <name>`.

## Sources

- A question reads **one table**, in **one stage of MBQL**: no native SQL, no explicit joins, no custom columns, no parameters. Compute in the app, though Metabase can't draw a value computed there (`data-app-ui`).
- Any table of the instance may be the source. A metric, measure or segment the question uses must already exist on the instance: prefer one that matches the concept over rebuilding it with filters of your own.
- **No other question as a source**, the app's own included.

When the app needs a table, metric, measure or segment the instance lacks, stop and name what's missing. Never work around the gap with a copy of the data or SQL.

## Questions

Each question is one file in `collections/data_apps/data_app__<slug>/`, the folder beside the collection's own file `data_app__<slug>.yaml` (a dash in the slug is `_` in both names).

1. Write the query as `mb query` runs it, with numeric ids from `mb table list` and `mb table fields`, in a scratch file outside the repository, and probe it: `mb query --file q.json` (`mbql`).
2. Convert it to the form files hold, with names in place of ids: `mb serialization external-query --file q.json`.
3. Write `collections/data_apps/data_app__<slug>/<name>.yaml` with that query:

   ```yaml
   name: Big orders
   entity_id: <from mb nano-id>
   creator_id: <email of a user on the instance: ask the user for theirs>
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

4. `mb serialization normalize collections/data_apps` fills in the rest and rewrites each question file as an export writes it. Pass the whole folder: it holds the app's collection file, which a question needs until the first import puts the collection on the instance. It exits 1 and lists each file it refuses, with the cause: one that doesn't parse or doesn't match a question's schema (an unknown key, a bad `entity_id`, a malformed query or reference), in which case no file is rewritten, or one whose collection is missing. Fix those and run it again. Never hand-edit what it filled in.
5. Generate (_Generate_). Normalize doesn't report a database, table or field that doesn't exist on the instance, nor a `creator_id` that is no user's email; `generate-queries` refuses the first three, naming the file, and the email is yours to check.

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
// Generated from the app's YAML files. Do not edit: change those and generate this file again.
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

Run it after every change to a question file, then `npm run typecheck` in the app, which catches code still using a renamed or removed question or column. Never edit the file.

`columns` holds the columns the question returns, keyed by `name`, each with the `displayName` Metabase shows for it and a `jsType` of `string`, `number`, `boolean`, `Date` or `unknown`. A column's `name` keys the rows and names the column in runtime clauses: read it from this file, in the database's own case (`CREATED_AT` on H2, `created_at` on Postgres), never from SQL. A `Date` column's values arrive as ISO strings, and its row type is `string | null`: format them through `new Date(value)`.

## Rows: `useMetabaseQuery`

```tsx
import { useMetabaseQuery } from "@metabase/embedding-sdk-react/data-app";
import { bigOrders } from "../metabase.queries";

const { data, error, refetch } = useMetabaseQuery(bigOrders);
const rows = data?.rows ?? []; // row.id, row.total, typed from jsType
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

Both hooks take a second argument: one object with the clauses the UI changes, and `enabled`. They run as a stage on top of the question, so they name the columns it returns. Keep them in a `<Component>.query.ts` file next to the component, so its test mocks the same clauses (`data-app-testing`):

```tsx
import { aggregations, filter, orderBy } from "@metabase/embedding-sdk-react/data-app";

const [start, end] = range; // from DateRangePopover (data-app-filters)
const { query } = useMetabaseQueryObject(orderRows, {
  filters: start && end ? [filter(orderRows.columns.created_at, "between", [start, end])] : [],
  aggregations: [aggregations.sum(orderRows.columns.total, { name: "revenue" })],
  breakouts: [{ type: "column", name: "created_at", unit: "month" }],
  orderBys: [orderBy({ type: "column", name: "created_at" }, "asc")],
});
```

- A column is one of the question's `columns` (`orderRows.columns.total`), or `{ type: "column", name }` with a result column's `name`; a wrong name, or an operator its type doesn't take, fails to compile. A date breakout takes a `unit` (`day`, `week`, `month`, `quarter`, `year`).

  | Column type | Operators                                                                                                             |
  | ----------- | --------------------------------------------------------------------------------------------------------------------- |
  | string      | `=`, `!=`, `contains`, `does-not-contain`, `starts-with`, `ends-with`, `is-empty`, `not-empty`, `is-null`, `not-null` |
  | number      | `=`, `!=`, `>`, `>=`, `<`, `<=`, `between`, `is-null`, `not-null`                                                     |
  | date        | `=`, `!=`, `>`, `>=`, `<`, `<=`, `between`, `time-interval`, `is-null`, `not-null`                                    |
  | boolean     | `=`, `is-null`, `not-null`                                                                                            |

- `filter(...)` takes one value (`filter(col, "=", 42)`): `filter(col, "=", [a, b])` compiles but is not an IN filter, and several filters AND together. So a filter picks one value or All; for a multi-select, ask the user whether a single choice will do.
- Text operators are case-sensitive, with no option to change it: say so in the search box's placeholder.
- `time-interval` (`[-30, "day"]`, `[0, "year"]` for this year) is relative to when the query runs: a fixed window belongs in the question's file, not the hook.
- On a rows question, aggregate with any of `aggregations.count`, `sum`, `avg`, `median`, `min`, `max`, `distinct`, naming each result (`{ name: "revenue" }`) to order or read it by — two unnamed results of one operator collide, and generated names such as `sum_2` aren't stable. Never aggregate an aggregated question at runtime: a sum over its rows is wrong for distinct counts, averages, ratios and levels such as MRR. A runtime filter only picks its rows. So a date filter on it offers presets of whole, complete buckets at the question's own grain (Last month, Last 12 months on a month question), each range from the first bucket's start to the last bucket's start, and no Custom range; a KPI shows one bucket, as `scalar` (a `smartscalar` filtered to one bucket loses its comparison), with no All time. A filter on a column needs a question broken out by that column too; its All is no clause when the panel shows that column (a series per value), and otherwise a second question without that breakout, both hooks called and switched with `enabled`. When a request needs more, say so.
- A sort the user picks: map each choice to a column explicitly (`{ revenue: "revenue", orders: "order_count" }`) rather than passing the user's value through.
- `enabled: false` holds the query back, for example until the user picks an item.
- Write the arrays inline (spreads are fine): the hooks compare by content, so a new array per render doesn't refetch. A clauses object built outside the call needs `as const`, or `aggregations` loses the tuple type `breakouts` need; a shared `ReturnType<typeof filter>[]` built with `push` breaks the operator types the same way.

The controls that feed these clauses are `data-app-filters`. When the data is in place, release the app (`data-app`, _Release_).
