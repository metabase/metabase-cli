---
name: data-app-data
description: Give a Metabase data app its data — `src/metabase.schema.ts` from `mb data-app generate-schema`, questions over the Library's published tables and metrics as `defineQuery` exports in `src/metabase.queries.ts`, their entity IDs from `mb nano-id`, and the `useMetabaseQuery` and `useMetabaseQueryObject` hooks that run them, with runtime filter clauses, sorting and aggregation. Triggers — "show revenue by month in my data app", "list customers in the app", "add a KPI", "a chart of orders by category", "regenerate the schema". Creating and releasing the app is `data-app`; filter controls are `data-app-filters`; writes are `data-app-actions`; chart choice and sizing are `data-app-ui`.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataApps]
---

# Data in a data app

Before changing an existing app, pass the checks in `data-app`, _An existing project_: the template's config and factory, React 19, and the SDK tag.

A data app runs only the questions and actions it defines; its viewers can read nothing else. So every piece of data starts in its source:

1. Fetch `src/metabase.schema.ts` (below).
2. Define a question in `src/metabase.queries.ts` (below) or an action in `src/metabase.actions.ts` (`data-app-actions`).
3. Pass the export to a hook. The dev preview runs it at once; Metabase runs it once the app is released (`data-app`, _Release_).

## Sources: the semantic layer only

An app reads only what the user curated in the Library, and `src/metabase.schema.ts` holds exactly that. Metabase refuses a question that breaks these rules:

- **Tables published to the Library**, and nothing else: the source table, every table reached through a foreign key column, and the tables behind its segments and measures.
- **Metrics in the Library**, as aggregations, and the segments and measures of published tables. Every number the app shows comes from a metric first: it is the one central definition. Only when the Library has none for the concept, use one plain aggregation of a column (`aggregations.sum(orders.fields.netAmount)`, a `count`), never filters and thresholds of your own that rebuild a metric.
- **No other question as a source** — not one of the app's own, a model or a metric. Every question starts from a published table.
- **One stage of MBQL**, never native SQL, with no explicit joins and no custom columns: reach another table through a foreign key column. Never compute a figure in the app from a query's rows — no total, average, share, ratio or change in TypeScript: when no metric or plain aggregation returns it, leave it out and ask the user for the metric (`data-app-ui`). Sort and limit in the query, not in the app.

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

- Before planning, profile the tables with one read-only `mb query` of native SQL (`"stages":[{"lib/type":"mbql.stage/native","native":"SELECT …"}]`; the app itself uses only `defineQuery`): each date column's `min` and `max`, and each name column's `count(distinct …)` against `count(*)`.
- Anchor every window to the data's last date with `completeWindow` from `src/periods.ts`, never to today: the data may end months ago, and `time-interval` or "last 30 days" then returns nothing.
- Trends start and end at complete periods: a partial first or last month plots as a cliff.
- When names repeat (`count(distinct name) < count(*)`), break out and list by id, and show a second identifier beside the name (city, region).
- A headline number and the breakdown under it come from the same question or the same filters, so they reconcile.
- A KPI that comes back `null` is a query to fix, not a "–" to ship.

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
- The export's name is the question's name in Metabase, as written (`customerList`).
- Each `entityId` comes from `mb nano-id` (`mb nano-id --count <n>` for several), never invented or copied. Keep an export's `entityId` when you edit it: a new one replaces the question with another.

Plan the questions from what the app shows and picks from — each chart, KPI, table and filter option list needs one, and several panels may share one. Each takes one of two shapes:

- **Aggregated**, when the breakdown is fixed: revenue by month, top products. Runtime clauses can then name only the columns it returns, its breakouts and aggregations.
- **Rows**, when a runtime filter targets a column an aggregation would drop — revenue by month, filtered by product category. The question returns the raw columns (`CREATED_AT`, `TOTAL`, `CATEGORY`), and the hook filters and aggregates them at runtime (_Runtime clauses_). When a Library metric or measure defines the number, never rebuild it from rows: filter an aggregated question instead (_Runtime clauses_).

Also:

- A grouped question sorts only by its own breakouts or aggregations: pass the aggregation or breakout object itself to `orderBy`, never a table field. A field there fails with "orderBys for grouped queries must use query breakouts or aggregations included in the query".

  ```ts
  const revenue = aggregations.sum(orders.fields.total, { name: "revenue" });

  export const bestMonths = defineQuery({
    entityId: "Qm2xT8vLc4RbN6sWp1HzJ",
    source: orders,
    aggregations: [revenue],
    breakouts: [breakout(orders.fields.createdAt, { unit: "month" })],
    orderBys: [orderBy(revenue, "desc")],
    limit: 6,
  });
  ```

- A list shows what fits a screen: sort it by what matters, `limit` it (10 to 25 rows) or page it, and say how many the rest are. Never list every row of a table.
- Rows show an entity's name (a store's name and city), never its raw id (`store_154`): join or look up the name.
- A question filtered at runtime has no `limit` of its own: it would apply before the filters. Put the limit in the hook. A question nothing filters, such as "the 20 latest reviews", keeps its sort and limit.
- To drop a question, delete its export.

A result column's `name` keys the rows and names the column in runtime clauses: a field's `name` in `src/metabase.schema.ts`, in the database's own case (`CREATED_AT` here, `created_at` on Postgres), or an aggregation's — `count`, `sum`, or the `name` you gave it. Never take one from SQL:

- A column reached through a foreign key keeps its own name (`CATEGORY`, not `PRODUCTS__via__PRODUCT_ID__CATEGORY`). Where the result already has a column of that name, it comes back with `_2` added: the product's `NAME` and its category's are `NAME` and `NAME_2`. Only the rows' keys change: a question labels the column itself ("Category → Name").
- A foreign key that Metabase displays as a name returns that name as an extra column: `USER_ID` comes with a `NAME` column whose `displayName` is "User ID". Show `NAME`; filter by `USER_ID`.
- A `Date` column's values arrive as ISO strings, though the row type is `string | Date`: format them through `new Date(value)`.

## Rows: `useMetabaseQuery`

```tsx
import { useMetabaseQuery } from "@metabase/embedding-sdk-react/data-app";
import { revenueByMonth } from "../metabase.queries";

const { data, error, refetch } = useMetabaseQuery(revenueByMonth);
const rows = data?.rows ?? []; // row.CREATED_AT, row.revenue, typed from jsType
```

- Rows are objects keyed by column `name`. Never index them by position or cast them, and guard `null` values.
- `data` is `null` until the first answer, and stays `null` while the query is held back with `enabled: false` — show the before-a-choice state then. Otherwise `isLoading` is true while a run is in flight (it stays false while held back), and `data.rows.length === 0` is empty.
- `error` is `unknown`. A refused or failed query sets it to the response, `{ status, data }`, whose `data` is the server's message or an object with a `message`; anything else is an `Error`. `errorMessage` in `src/format.ts` reads it, and `QueryPanel` in `src/ui.tsx` renders a panel's loading, error and empty states from the hook's result, showing a plain error with "Try again" and leaving the server's message to the diagnostics feed: `<QueryPanel data={data?.rows} isLoading={isLoading} error={error} onRetry={refetch} height={240} emptyTitle="No orders this month">{(rows) => …}</QueryPanel>`. Format every value through `src/format.ts`.
- Call each hook once, in the highest component that needs the data, and pass the result down. Never call a hook in a loop or a condition.

## Charts: `useMetabaseQueryObject`

A chart, KPI or table Metabase can draw renders as an SDK question:

```tsx
import { StaticQuestion, type MetabaseCard } from "@metabase/embedding-sdk-react";
import { useMetabaseQueryObject } from "@metabase/embedding-sdk-react/data-app";
import { useMemo } from "react";

import { chartSettings } from "../charts";
import { ChartFrame, QueryPanel } from "../ui";

const { query, isLoading, error } = useMetabaseQueryObject(revenueByMonth);
const card = useMemo(
  () =>
    ({
      query,
      visualization: "line",
      visualizationSettings: chartSettings({
        measure: "sum",
        xTitle: "",
        yTitle: "Net revenue",
        dates: true,
      }),
    }) satisfies MetabaseCard,
  [query],
);

return (
  <QueryPanel
    data={query}
    isLoading={isLoading}
    error={error}
    height={360}
    emptyTitle="No revenue yet"
  >
    <ChartFrame height={360}>
      {(width) => <StaticQuestion card={card} width={width} height={360} />}
    </ChartFrame>
  </QueryPanel>
);
```

- Always pass `visualization`: without one Metabase picks a default, often a table. A chart also takes `chartSettings` from `src/charts.ts`. Which chart, its settings and its size: `data-app-ui`.
- Build `card` with `useMemo` keyed on `query`: a new object re-runs the question.
- Render `error` wherever this hook is used: reading only `query` makes a failed question look like endless loading.

## Runtime clauses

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

  | Column type | Operators                                                                                                             |
  | ----------- | --------------------------------------------------------------------------------------------------------------------- |
  | string      | `=`, `!=`, `contains`, `does-not-contain`, `starts-with`, `ends-with`, `is-empty`, `not-empty`, `is-null`, `not-null` |
  | number      | `=`, `!=`, `>`, `>=`, `<`, `<=`, `between`, `is-null`, `not-null`                                                     |
  | date        | `=`, `!=`, `>`, `>=`, `<`, `<=`, `between`, `time-interval`, `is-null`, `not-null`                                    |
  | boolean     | `=`, `is-null`, `not-null`                                                                                            |

- `filter(...)` takes one value (`filter(col, "=", 42)`): `filter(col, "=", [a, b])` compiles but is not an IN filter, and several filters AND together. So a filter picks one value or All; for a multi-select, ask the user whether a single choice will do.
- Text operators are case-sensitive, with no option to change it: say so in the search box's placeholder.
- `time-interval` (`[-30, "day"]`, `[0, "year"]` for this year) is relative to when the query runs: a fixed window belongs in the definition, not the hook.
- On a rows question, aggregate with any of `aggregations.count`, `sum`, `avg`, `median`, `min`, `max`, `distinct`, naming each result (`{ name: "revenue" }`) to order or read it by — two unnamed results of one operator collide, and generated names such as `sum_2` aren't stable. Never aggregate an aggregated question at runtime: a sum over its rows is wrong for distinct counts, averages, ratios and levels such as MRR. A runtime filter only picks its rows. So a date filter on it offers presets of whole, complete buckets at the question's own grain (Last month, Last 12 months on a month question), each range from the first bucket's start to the last bucket's start, and no Custom range; a KPI shows one bucket, as `scalar` (a `smartscalar` filtered to one bucket loses its comparison), with no All time. A filter on a column needs a question broken out by that column too; its All is no clause when the panel shows that column (a series per value), and otherwise a second question without that breakout, both hooks called and switched with `enabled`. When a request needs more, say so.
- A sort the user picks: map each choice to a column explicitly (`{ revenue: "revenue", orders: "order_count" }`) rather than passing the user's value through.
- `enabled: false` holds the query back, for example until the user picks an item.
- Write the arrays inline (spreads are fine): the hooks compare by content, so a new array per render doesn't refetch. A clauses object built outside the call needs `as const`, or `aggregations` loses the tuple type `breakouts` need; a shared `ReturnType<typeof filter>[]` built with `push` breaks the operator types the same way.

The controls that feed these clauses are `data-app-filters`. When the data is in place, release the app (`data-app`, _Release_).
