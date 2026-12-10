---
name: data-app-ui
description: Write a Metabase data app's UI — what the sandbox blocks and what replaces it, external APIs through `allowed_hosts`, layout and sizing, the SDK theme, a custom error state, the SDK components on offer, a Metabase chart versus a hand-drawn one and its visualization settings, pages with `DataAppRouter`, and what the app may show. Triggers — "change the layout", "theme the app", "add a page", "link between pages", "call an external API from the app", "the chart overflows", "invisible chart labels", "make it look like our brand". Creating and publishing is `data-app`; its data is `data-app-data`.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataApps]
---

# A data app's UI

Before changing an existing app, pass its checks, React 19 among them (`data-app`, _An existing project_).

Everything here runs inside the sandbox, the same in the dev preview as in Metabase; check each change in the preview and its diagnostics feed (`data-app`).

## Floor

These bind every app and story, even when nothing else in this skill is read.

**Floor**, never waived:

1. Every figure comes from a metric in the Library, or else one plain aggregation (`sum`, `count`) in the query: no invented metric, status, trend or "live" label, and no total, average, share, ratio, change or best row worked out in the app; leave it out instead.
2. Every color and font goes through the look's tokens (`var(--app-*)`, `var(--font-*)`, `tokens`); no color literal outside `src/looks.ts`, `src/look.ts` and `src/tokens.ts`, and no webfont.
3. No card inside a card, no emoji or glyph as an icon, no `transition: all`.
4. Names joined in the query, never ids; labels humanized, never a raw `snake_case` column. Rows that share a name say what tells them apart (city, code), or are grouped under it; rows that repeat one another merge into one with a count. Every quantity carries its unit.
5. Every region that loads data has its loading, empty, error and full states (`QueryPanel`).
6. Widths from `fr`, `%`, `minmax(0, …)` and `max-width`: at 390px wide nothing overflows the page.
7. Every control shows `:focus-visible`, and motion honors `prefers-reduced-motion`.
8. Every app page shows at least two Metabase charts: a `StaticQuestion` or `InteractiveQuestion` whose `visualization` is a chart (line, area, bar, combo, row, pie, scatter, funnel, waterfall, map, …), not a table, a scalar or an object. Stories are exempt.
9. A list or a table of decisions shows 10 rows a page with its count and a pager (`ListPane`'s and `ActionTable`'s `pageSize`, `usePages` for a hand-built table), sorted by the measure the reader decides on, which its title or meta names ("Most short first").
10. A row's actions are quiet: the secondary `Button` in `ActionTable`'s `actions`. The one filled button sits in `bulkActions`, for the rows the reader picks, or in the row's `Drawer`.
11. A playbook, a look from `npm run look` or the request, and a filled `BRIEF.md` before any UI code.
12. Run `npm run check:design` before you're done, and fix every FAIL.

**Reflex**, a model's default, waived only with a reason on the brief's `Waivers:` line:

- Gauges or sparklines standing in for a chart Metabase can draw.
- A list beside a record pane as the page's body: lists and records sit under the charts, or open in a drawer.
- A sidebar shell with seven pages or fewer.
- The accent on anything but the primary action, the selection and state.
- A grid of identical bordered cards as the page's structure.
- A composition picked by habit: one a neighbouring request would get unchanged.
- A column that says the same on every row, such as a status the title already names: say it once, in the title.
- A toned chip on every row: a chip marks the rows that differ. The measure a table is sorted by is an `InlineBar` in its cell, with a `marker` at what it's compared against (the reorder level, the network median).

**Finish**, answered and never blocking: tabular numerals on compared numbers, sentence case, a chart form that fits its data, spacing on a 4px step, a story's headlines written as claims.

## Source

- Plain ESM and TSX. SDK components come from `@metabase/embedding-sdk-react`; the data hooks, routing, `copy`, `DateRangePopover`, `DateRangeCalendar` and `useDateFormatter` from `@metabase/embedding-sdk-react/data-app`. JSX needs no `import React`; import hooks and React types by name.
- React, React DOM and both SDK entries come from the host. Never read SDK values off `globalThis`: the sandbox globals there are private.
- On Metabase 65 or earlier (`mb auth status --json | jq -r .version.tag`), the host runs React 18: write code that runs on both 18 and 19, without React 19 APIs such as `use`, `useOptimistic`, `useActionState` or async transitions. The project itself stays on React 19 (`data-app`, _An existing project_).
- The build is one self-contained file: CSS is inlined, `import logo from "./logo.png"` is a data URI, `import Icon from "./icon.svg?react"` a component (add `declare module "*.svg?react";` in a `.d.ts` under `src/` if the editor doesn't know it). Keep large binaries out. There's no `index.html` and no Vite plugin to add: solve it in `src/`.
- Once the app grows: `src/App.tsx` for routing and composition, `pages/` one file per screen, `components/`, `hooks/`, `lib/` for pure helpers.

## What the app shows

- Only what Metabase returned, or deterministic transforms of it: no sample data, invented KPIs, trends, statuses, or claims such as "real-time" or "at risk" the data doesn't support. A section no question supports is left out.
- Don't read a `rate`, `score`, `margin` or `percent` column as a percentage or threshold — no `%`, `* 100`, colors or stars — unless its field's `semanticType` in `src/metabase.schema.ts`, or the user, says so.
- Every panel has a loading state, its error, and an empty state for no rows — never an empty slot or a stale value. Wrap each query's panel in `QueryPanel` from `src/ui.tsx`, which renders all three; its `emptyTitle` says which kind of empty ("No orders this week", "No stores match these filters").
- Label with names joined in the query, not ids (`displayName` in `src/format.ts` falls back to "Store 154" only for an empty name); currency to two decimals, counts as integers; a `null` breakout is "Unknown". A trend needs several points: never a sparkline from one value. Cap long lists (floor 9).

## Visual design

A data app is an app people do a job in, or a story people read: not a dashboard. Before you write the UI, read this skill's `references/visual-design.md` and follow it, in order:

1. Pick the playbook the request's job fits, without stopping to ask: desk, monitor, board, form-tool, story-cards, deck or long-read. Read its `references/playbook-<name>.md`.
2. In the app, `npm run look -- --name "<app name>" --playbook <name> --request "<the user's request>"` deals three looks and starts `BRIEF.md`. Pick the one that carries the request: `npm run look -- --use <look>`.
3. Fill in `BRIEF.md`: the playbook's reference layout adapted to this request and a variation that keeps its signature, the one that fits the job best and why, the mirror test, the signature, and the look and why.
4. Build it from the parts in `src/ui.tsx`, Metabase charts first, or `src/story.tsx` for a story.
5. Run `npm run check:design` and fix every FAIL.
6. End your final message with the brief's "Tell the user" line: the playbook you built and why.

If your harness has a dataviz or frontend design skill, use it for direction. Metabase charts come first, and this guide's data rules and floor win.

```bash
mb skills get data-app-ui --full --max-bytes 0 --json \
  | jq -r '.data[0].references[] | select(.path == "references/visual-design.md") | .content'
```

## What the sandbox blocks

| Blocked                                                                                                    | Use instead                                                                               |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `fetch` to Metabase or to any origin outside the app's `allowed_hosts`; `XMLHttpRequest`; `WebSocket`      | The data hooks for Metabase; _External APIs_ for anything else.                           |
| `alert`, `confirm`, `prompt`                                                                               | A modal in your own tree.                                                                 |
| `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`                                           | Nothing persists across reloads; persist through an action (`data-app-actions`).          |
| `window.open`, `history.pushState`, `history.replaceState`                                                 | `useDataAppLocation().navigate`; `<a target="_blank" rel="noopener">` for external links. |
| `navigator.clipboard`, `execCommand("copy")`                                                               | `await copy(text)` in a user event — write-only, there's no paste.                        |
| `navigator.geolocation` and other device APIs                                                              | Nothing.                                                                                  |
| Key, input, composition and clipboard listeners (`keydown`, `paste`, `input`, …) on `window` or `document` | A React handler (`onKeyDown`, `onPaste`, …) on your own element.                          |

**External APIs.** A raw `fetch` reaches only the origins in the app's `allowed_hosts`, exact or with a `*.` subdomain wildcard, listed in `data_app.yaml` beside `package.json`:

```yaml
allowed_hosts:
  - https://api.example.com
```

The preview reads the list there: restart `npm run dev` after changing it. Metabase applies it once the app is released (`data-app`, _Release_). Never list the Metabase URL. In Metabase the same list governs `<iframe src>` and native `<form action>` submits, and the target must allow framing; the preview blocks both. Use `<form onSubmit>` with `preventDefault`: a native submit navigates the app away.

## Layout

- The root element gets `minHeight: "100vh"` (plus `boxSizing: "border-box"` with padding) and the page background; never `height`. Regions that reach the bottom, such as a sidebar, go in a flex-column root with `flex: 1`. Check the emptiest screens — loading, empty, a lone KPI — since they render shortest.
- SDK questions don't size to their parent: pass `height` and `width` to the component that draws (`StaticQuestion`, `InteractiveQuestion`, or `InteractiveQuestion.QuestionVisualization`) — the height actually left in its panel, or `height="100%"` in a fixed-height box. Take `width` from `ChartFrame` in `src/ui.tsx`, which measures its column, never a fixed pixel width: `<ChartFrame height={320}>{(width) => <StaticQuestion card={card} width={width} height={320} />}</ChartFrame>`. A KPI needs little height: about `120` for a `scalar`, more for a `smartscalar`'s comparison or a `gauge`.
- Lay panels side by side in `PanelGrid`, which stacks them on a phone. Any grid or flex row of your own gives its children `min-width: 0`, a table drawn in React is an `ActionTable`, whose rows stack on a phone with their decisions in reach, and every other table must be a `StaticQuestion` (_A Metabase chart or your own_ says which). Any other table of your own goes in `ScrollArea`, so wide content scrolls inside its panel, never the page.
- Don't wrap an SDK question in `overflow: hidden`, hover transforms or hover-driven layout shifts: its menus and tooltips need stable geometry.

## Theme

`src/theme.ts`, passed as `providerProps.theme`, is the only way to style SDK components, one theme for the whole app; it never styles your own UI (inline styles or CSS modules). The template builds it from `src/tokens.ts`, which derives every color from the look in `src/look.ts`: change the look, not the theme.

| Key                                                    | Rule                                                                                                                                     |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `colors.brand`                                         | The app's accent.                                                                                                                        |
| `colors["brand-hover"]`, `colors["brand-hover-light"]` | A light tint (`#EAF4FF` for a blue brand), never the saturated brand.                                                                    |
| `colors.charts`                                        | All 8 slots, starting with `brand`, vivid and distinct — never pale tints, which can color labels. An empty slot keeps Metabase's color. |
| `colors.background`, `colors["background-secondary"]`  | The color of the SDK component's own container: `white` inside a white card.                                                             |
| `colors["text-primary"]`, `-secondary`, `-tertiary`    | Contrast with `background`; set them whenever you set it. Missing contrast is the "invisible chart labels" bug.                          |
| `colors.positive`, `colors.negative`, `fontFamily`     | Up and down in trends and changes; the SDK's typeface. A `text-hover` must contrast with both brand-hover colors in open menus.          |

**Error state.** A question that can't load shows Metabase's neutral error. To match the app, add an `errorComponent` to `providerProps` — it replaces the error of every SDK component, so keep the wording generic, render its `message` (a `ReactNode`) as it is, and use no data hooks in it:

```tsx
import type { SdkErrorComponentProps } from "@metabase/embedding-sdk-react";

export function AppError({ message }: SdkErrorComponentProps) {
  return <div style={{ padding: 16, color: "var(--app-text-secondary)" }}>{message}</div>;
}
// src/index.tsx: providerProps: { theme, errorComponent: AppError }
```

## SDK components

| Import                | For                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------- |
| `StaticQuestion`      | A chart, KPI or table without drill-through — the default.                              |
| `InteractiveQuestion` | One meant to be explored: drill-through, chart switching; pass `isSaveEnabled={false}`. |

Both take the `card` built from `useMetabaseQueryObject` (`data-app-data`). Dashboards and the authoring components (`CreateQuestion`, `CreateDashboardModal`, saving from the editor) don't work in an app: an app can't save content.

## A Metabase chart or your own

Draw every chart, KPI and table as a Metabase question with `StaticQuestion` or `InteractiveQuestion` first, even where it then looks different from the design or the app it replaces, as long as a reader understands the data the same way. Ask "would a reader understand the data differently?", never "which looks closer to the design?", and decide per element, not per page.

- **Yes:** bar, line, area, combo, row, pie, scalar, smartscalar, gauge, progress, funnel, scatter, waterfall, boxplot, sankey, pivot, map, tables. Render it with `useMetabaseQueryObject` and `StaticQuestion` (`data-app-data`). It keeps the instance's formatting, tooltips, theming and drill-through. Which chart answers which question, scatter and box plot included: `references/visual-design.md`, _Which chart_.
- **Still yes when only the look differs** from the design or the app it replaces: another chart style, legend or tooltip, a table without its row numbers. Put what Metabase doesn't draw beside the question (a caption, a note), or leave it out.
- **Never compute a value in the app** (a rate, share, change or best row from a query's rows): use the Library metric that carries it, or one plain aggregation (`data-app-data`); with neither, leave it out and name the metric the user could add.
- **No:** Metabase can't draw it, or its version would change how a reader understands the data: scorecards, timelines, calendar grids, one visual no single question returns, or a widget the user asked to have drawn without Metabase. A request that the app look like a design, a brand or another app is not that request. Draw it from `useMetabaseQuery` rows, with SVG or a chart library the app already has.
- A table must be a `StaticQuestion` with `visualization: "table"` when there is no row button and no cell Metabase's table can't draw. Only rows that carry buttons, or cells that draw a part of your own, make it an `ActionTable` from `useMetabaseQuery` rows.
  - Metabase's table draws a plain bar per row (`column_settings: { '["name","waiting"]': { show_mini_bar: true } }`) and tints a cell by a rule (`table.column_formatting`). Its names come from a join in the query, never an id the app maps in React.
  - An `ActionTable` earns its place with row decisions (`actions`, `bulkActions`, a `Drawer` through `onOpen`) or a cell part: an `InlineBar` with a `marker`, a `Sparkline`, a toned `Pill` or `StatusDot`, a `Delta`, an `Avatar` or `Swatch`. `npm run check:design` fails one with neither.
- A table the user picks a row from, to drive another panel, is drawn from `useMetabaseQuery` rows with a button per row: an SDK question reports no row click.
- A KPI is `scalar`, `smartscalar`, `gauge` or `progress` — on a question filtered at runtime to one bucket, `scalar` (a `smartscalar` loses its comparison); put what Metabase doesn't draw (a caption, stars) beside it. A KPI with its change from the last period is a `smartscalar` (one aggregation by a date bucket), never two numbers subtracted in the app.
- `InteractiveQuestion`: pass `isSaveEnabled={false}`, and `title={false}` in a panel with its own heading. Children replace its layout: `<InteractiveQuestion card={card}><InteractiveQuestion.QuestionVisualization height={360} /></InteractiveQuestion>` is the chart alone.

**Chart settings.** Every `bar`, `line`, `area`, `combo` and `row` card takes `visualizationSettings: chartSettings({ measure, xTitle, yTitle, dates, series })` from `src/charts.ts`, and `npm run check:design` fails a chart card without settings:

- `measure` is the result column the chart draws: the aggregation's `name` when the query gives one (`aggregations.count({ name: "requests" })` is `requests`), else Metabase's own (`count`, `sum`, `avg`). It takes the look's accent; a name that matches no column changes nothing, so check the color in the preview. Metabase otherwise colors a series by a hash of its column's name, so each chart on a page gets a different hue.
- `xTitle` and `yTitle` title the axes in words ("Orders", "Hour"), or `""` where the panel's title already says it. Metabase's own read "Ordered At: Day" and "Sum of Net Revenue".
- `dates: true` on a time axis shortens month and day names, so more ticks fit.
- A chart broken out by a category (a stacked bar by status, a line per channel) draws one series per value, named by the value, which `measure` doesn't reach. When the values mean good, bad or waiting, give each its tone: `series: { approved: "positive", pending: "warning", rejected: "negative" }`, the same tones its `Pill`s use. Values with no such meaning (channels, regions) keep the look's chart colors.
- Spread more keys over it for one chart: `{ ...chartSettings({ … }), "graph.y_axis.min": 0 }`.
- A chart by hour of day breaks out by the `hour-of-day` extraction, never the `hour` bucket, and adds `"graph.x_axis.scale": "ordinal"` and `column_settings: { '["name","<column>"]': { time_style: "h A" } }`: one labelled bar per hour, "10 AM". An `hour` bucket draws a time axis that labels a bar or two with a full timestamp.
- A money measure on the y axis: `column_settings: { '["name","sum"]': { number_style: "currency", currency: "USD" } }`.

**Other visualization settings.** Add other keys only for a change the user asked for, or `scalar.field` on a KPI whose first column isn't the number. Their keys are a question's `visualization_settings` keys — the `visualization` skill lists them — and the installed types decide what's legal (`chartSettings` holds only keys they allow): `rg -n "<key>|declare type .*VisualizationSettings" node_modules/@metabase/embedding-sdk-react/dist/index.d.ts`, never the whole file, never from memory. Keep them few: keys such as `graph.dimensions`, `pie.metric` and `column_settings` name result columns and break when the question changes.

- A `table` with two breakouts and one aggregation renders as a pivot when a breakout has at most 16 values; `{ "table.pivot": false }` keeps one row per group.
- A scalar shows the first column: with a key or breakout column first (a date on a month question), point it at the number with `{ "scalar.field": "avg_rating" }`.
- A header: `column_settings: { '["name","approvers"]': { column_title: "Approvers" } }`.

## Pages

No router library — it calls `history.pushState`, which the sandbox blocks. Wrap the app once in `<DataAppRouter>`, link with `<DataAppLink to="/customers/42">` (an `<a href>` that takes the usual anchor props), and read `{ pathname, navigate }` from `useDataAppLocation()`. There's no `useParams`: match `pathname` yourself.

```tsx
const TABS = [
  { path: "/", label: "Overview", render: () => <Overview /> },
  { path: "/customers", label: "Customers", render: () => <Customers /> },
];
// `/` and any unknown path open the first tab
const activeTab = (pathname: string) =>
  TABS.find((tab) => tab.path !== "/" && pathname.startsWith(tab.path)) ?? TABS[0];

function Page() {
  const { pathname } = useDataAppLocation();
  const customerId = pathname.match(/^\/customers\/(\d+)$/)?.[1];
  return customerId ? <CustomerDetail id={Number(customerId)} /> : activeTab(pathname).render();
}
// nav: <DataAppLink to={tab.path} aria-current={tab === activeTab(pathname) ? "page" : undefined}>
// App: <DataAppRouter><Nav /><Page /></DataAppRouter>
```

Metabase mirrors each route to `/apps/<slug>/<path>`, and a reload there opens that page. A middle-click opens a new tab only in the preview; in Metabase that tab shows "This data app can't be opened directly." Check in the preview: reload on a sub-path, then on `/` — the first tab shows, marked selected.

<!-- requires: dataAppPdfExport -->

## Saving as PDF

Needs Metabase 66 or later, with the SDK on `0.66` or later. `window.print()` and PDF libraries don't work in the sandbox. Call `exportToPdf(element, { fileName })` from `@metabase/embedding-sdk-react/data-app` in a button's `onClick`: it throws outside a click. It saves the element as it looks on screen, Metabase charts included, with pages breaking between the element's children, so make each panel a direct child.

<!-- /requires -->

## Before handoff

`npm run dev` only transpiles: run `npm run typecheck` after every round of edits and fix what it reports, and report the result, errors grouped by cause. Run `npm run check:design` and fix every FAIL. Search the changed files and fix what turns up: `card={{` (every `card` comes from `useMemo`), `row[0]` and `as unknown as` (rows are keyed by column name), `<select` for a list from a question (`data-app-filters`), `type="date"` and `new Date("` (a date string parsed as UTC) in a date filter, and `* 100` or a number followed by `%` in rendered text (`grep -nE '[0-9}]\s*%'`, then skip CSS sizes such as `"100%"`). Pass the tests (`data-app-testing`, _Before handoff_) with `npm run dev` running, read the diagnostics feed right after the e2e run, which mounts every panel, then release the app (`data-app`, _Release_).
