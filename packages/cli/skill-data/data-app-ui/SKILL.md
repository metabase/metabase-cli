---
name: data-app-ui
description: Write a Metabase data app's UI — what the sandbox blocks and what replaces it, external APIs through `allowed_hosts`, layout and sizing, the SDK theme, a custom error state, the SDK components on offer, a Metabase chart versus a hand-drawn one and its visualization settings, pages with `DataAppRouter`, and what the app may show. Triggers — "change the layout", "theme the app", "add a page", "link between pages", "call an external API from the app", "the chart overflows", "invisible chart labels", "make it look like our brand". Creating and publishing is `data-app`; its data is `data-app-data`.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataApps]
---

# A data app's UI

Before changing an existing app, pass its checks, React 19 among them (`data-app`, _An existing project_).

Everything here runs inside the sandbox, the same in the dev preview as in Metabase; check each change in the preview and its diagnostics feed (`data-app`).

## Floor, vocabulary and defaults

The **floor** binds every app and story, even when nothing else here is read: correctness and safety. The **vocabulary** is the template's parts (`references/components.md`): use them or build your own; no check asks for one. The **playbooks** name the jobs a data app does. When the request's job is a playbook's, its job, the questions its _Information design_ asks and its _Signature_'s checks hold, with the floor; its layout (_One way to build it_), its parts and its taste (_What makes it work_) are a default, and a better layout for the same job wins, written in `BRIEF.md`'s Compositions under the playbook's name. Items 12 and 13 and _Visual design_ apply only where `package.json` has `brief` and `check:design` (`data-app`, _An existing project_).

**Floor**, never waived:

1. Every figure comes from a query: no invented metric, status, trend or "live" label.
2. Every color and font is the instance's look: Tailwind's theme classes (`bg-surface`, `text-ink-secondary`), `tokens` in code; no color literal outside `src/kit/palette.ts`, `src/look.ts` and `src/kit/tokens.ts`, and no font from another site.
3. Type and space come from the theme's scales (`src/index.css`): no Tailwind value in brackets in a page file; a part of your own in `src/components/` may hold exact geometry. `cn` comes from `@/lib/utils`.
4. Names joined in the query, never ids; labels humanized, never a raw `snake_case` column. Rows that share a name say what tells them apart (city, code); rows that repeat one another merge with a count. Every quantity carries its unit.
5. Every region that loads data has its loading, empty, error and full states, never an empty slot or a stale value (`QueryPanel`, whose `emptyTitle` says which kind of empty: "No orders this week").
6. On a phone nothing overflows the page, no table is cut by its card and no legend is cut short.
7. Every control shows `:focus-visible`, and motion honors `prefers-reduced-motion`. Nothing the sandbox blocks (_What the sandbox blocks_).
8. A page that reports shows at least two Metabase charts: a `StaticQuestion` or `InteractiveQuestion` whose `visualization` is a chart (line, bar, row, pie, scatter, map, …), not a table, a scalar or an object. An app that runs an action, and a story, are exempt.
9. A list the app draws pages past 25 rows; a report's Metabase table shows at most 10 rows, after the charts.
10. An action is a button that looks like one, labelled with what happens. State colors mark the record, never its buttons.
11. Dates and figures never wrap: `nowrap` in tabular numerals (`<time>` and `<data>` are, under `AppRoot`).
12. The look `npm run brief` writes, and a filled `BRIEF.md`, its System included, before any UI code.
13. Run `npm run check:design` after your last edit, and fix every FAIL.

**Reflex**, a model's default, waived only with a reason on the brief's `Waivers:` line:

- Gauges or sparklines standing in for a chart Metabase can draw.
- On a dashboard, a list and a record as the body.
- A sidebar shell with seven pages or fewer.
- The accent on anything but the primary action, the selection and state.
- A grid of identical bordered cards as the page's structure, or a card inside a card.
- An emoji or glyph as an icon (draw it as inline SVG), or `transition: all`.
- A composition a neighbouring request would get unchanged.
- A column that says the same on every row: say it once, in the title.
- A toned chip on every row: a chip marks the rows that differ.

**Finish**, answered and never blocking: tabular numerals on compared numbers, sentence case, a chart form that fits its data, spacing from the scales, a story's headlines written as claims.

## Source

- Plain ESM and TSX. SDK components come from `@metabase/embedding-sdk-react`; the data hooks, routing, `copy`, `DateRangePopover`, `DateRangeCalendar` and `useDateFormatter` from `@metabase/embedding-sdk-react/data-app`. JSX needs no `import React`; import hooks and React types by name.
- React, React DOM and both SDK entries come from the host. Never read SDK values off `globalThis`: the sandbox globals there are private.
- On Metabase 65 or earlier (`mb auth status --json | jq -r .version.tag`), the host runs React 18: write code that runs on both 18 and 19, without React 19 APIs such as `use`, `useOptimistic`, `useActionState` or async transitions. The project itself stays on React 19 (`data-app`, _An existing project_).
- The build is one self-contained file: CSS is inlined, `import logo from "./logo.png"` is a data URI, `import Icon from "./icon.svg?react"` a component (add `declare module "*.svg?react";` in a `.d.ts` under `src/` if the editor doesn't know it). Keep large binaries out. There's no `index.html` and no Vite plugin to add: solve it in `src/`.
- Once the app grows: `src/App.tsx` for routing and composition, `pages/` one file per screen, `components/`, `hooks/`, `lib/` for pure helpers.

## What the app shows

- Only what Metabase returned, or deterministic transforms of it: no sample data, invented KPIs, trends, statuses, or claims such as "real-time" or "at risk" the data doesn't support. A section no question supports is left out.
- Don't read a `rate`, `score`, `margin` or `percent` column as a percentage or threshold — no `%`, `* 100`, colors or stars — unless its field's `semanticType` in `src/metabase.schema.ts`, or the user, says so.
- Label with names joined in the query, not ids (`displayName` in `src/kit/format.ts` falls back to "Account 154" only for an empty name); currency to two decimals, counts as integers; a `null` breakout is "Unknown". A trend needs several points: never a sparkline from one value. Cap long lists (floor 9).

## Visual design

A data app is an app people do a job in, or a story people read: not a dashboard. Where its scripts exist (_Floor_), read `references/visual-design.md` before you write the UI and follow it, in order:

1. Pick the playbook the request's job fits, without stopping to ask: a dashboard (monitor), an internal app (desk, form-tool, board), or a story (story-cards, deck, long-read). Read its `references/playbook-<name>.md`. A better layout for that job keeps the playbook: it goes in `BRIEF.md`'s Compositions. `--playbook none` only when no playbook's job fits the request.
2. `npm run brief -- --playbook <name or none> --instance <look>` starts `BRIEF.md` and writes the instance's look into `src/look.ts` (`references/visual-design.md`, section 2); `--instance none` only where the instance's settings can't be read.
   <!-- requires: whitelabelLook -->
   Else `<look>` is the instance's colors and font: `"$(for k in application-colors application-font application-font-files; do mb setting get "$k" --profile <name> --json; done | jq -sc 'map({(.key): .value}) | add')"`.
   <!-- /requires -->
3. Fill in every line of `BRIEF.md`, its System included (`references/visual-design.md`, section 3).
4. Build the page from the System's tree, Metabase charts first: the template's parts where they fit (`references/components.md`), your own from the primitives in `src/components/ui` and the theme's scales where they don't. A signature part is always the app's own.
5. Pass `npm run check:design`, then polish the page (`references/visual-design.md`, _Before handoff_).
6. End your final message with the brief's "Tell the user" line: the playbook you built and why.

```bash
mb skills get data-app-ui --full --max-bytes 0 --json \
  | jq -r '.data[0].references[] | select(.path == "references/visual-design.md") | .content'
```

## What the sandbox blocks

| Blocked                                                                                                                                    | Use instead                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `fetch` to Metabase or to any origin outside the app's `allowed_hosts`; `XMLHttpRequest`; `WebSocket`                                      | The data hooks for Metabase; _External APIs_ for anything else.                           |
| `alert`, `confirm`, `prompt`                                                                                                               | A modal in your own tree.                                                                 |
| `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`                                                                           | Nothing persists across reloads; persist through an action (`data-app-actions`).          |
| `window.open`, `history.pushState`, `history.replaceState`                                                                                 | `useDataAppLocation().navigate`; `<a target="_blank" rel="noopener">` for external links. |
| `navigator.clipboard`, `execCommand("copy")`                                                                                               | `await copy(text)` in a user event — write-only, there's no paste.                        |
| `navigator.geolocation` and other device APIs                                                                                              | Nothing.                                                                                  |
| Key, input, composition and clipboard listeners (`keydown`, `paste`, `input`, …) on `window` or `document`: it throws and unmounts the app | A React handler (`onKeyDown`, `onPaste`, …) on your own element.                          |

**External APIs.** A raw `fetch` reaches only the origins in the app's `allowed_hosts`, exact or with a `*.` subdomain wildcard, listed in `data_app.yaml` beside `package.json`:

```yaml
allowed_hosts:
  - https://api.example.com
```

The preview reads the list there: restart `npm run dev` after changing it. Metabase applies it once the app is released (`data-app`, _Release_). Never list the Metabase URL. In Metabase the same list governs `<iframe src>` and native `<form action>` submits, and the target must allow framing; the preview blocks both. Use `<form onSubmit>` with `preventDefault`: a native submit navigates the app away.

## Layout

- The root element gets `minHeight: "100vh"` (plus `boxSizing: "border-box"` with padding) and the page background; never `height`. Regions that reach the bottom, such as a sidebar, go in a flex-column root with `flex: 1`. Check the emptiest screens — loading, empty, a lone KPI — since they render shortest.
- SDK questions don't size to their parent: pass `height` and `width` to the component that draws (`StaticQuestion`, `InteractiveQuestion`, or `InteractiveQuestion.QuestionVisualization`) — the height actually left in its panel, or `height="100%"` in a fixed-height box. A `Chart` (`src/components/app`) measures its column, sets the height by its `size` and holds it while loading or failed: `<Chart result={useMetabaseQueryObject(revenueByStore)} spec={revenueByStoreCard} size="pair" />`; elsewhere `ChartFrame` (`src/kit/ui.tsx`) measures it. Never a fixed pixel width. A KPI needs little height: about `120` for a `scalar`, more for a `smartscalar`'s comparison or a `gauge`. A chart a click changes (switch tile, tab, toggle) takes `shows={measure}`, so it remounts at full height.
- The root is `AppRoot` (`src/kit/ui.tsx`): the look's tokens, the page ground, a scoped reset. Every grid or flex child of your own gets `min-w-0`.
- Don't wrap an SDK question in `overflow: hidden`, hover transforms or hover-driven layout shifts: its menus and tooltips need stable geometry.

## Theme

`src/kit/theme.ts`, passed as `providerProps.theme`, is the only way to style SDK components (beside the template's table-header rule in `src/kit/ui.module.css`), one theme for the whole app, never for your own UI. The template builds it from the look in `src/look.ts` through `src/kit/tokens.ts`: never change either, or the theme.

| Key                                                    | Rule                                                                                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `colors.brand`                                         | The app's accent.                                                                                                               |
| `colors["brand-hover"]`, `colors["brand-hover-light"]` | A light tint (`#EAF4FF` for a blue brand), never the saturated brand.                                                           |
| `colors.background`, `colors["background-secondary"]`  | The color of the SDK component's own container: `white` inside a white card.                                                    |
| `colors["text-primary"]`, `-secondary`, `-tertiary`    | Contrast with `background`; set them whenever you set it. Missing contrast is the "invisible chart labels" bug.                 |
| `colors.positive`, `colors.negative`, `fontFamily`     | Up and down in trends and changes; the SDK's typeface. A `text-hover` must contrast with both brand-hover colors in open menus. |

**Error state.** A question that can't load shows `AppError` from `src/kit/ui.tsx`, which the template's `src/index.tsx` passes as `providerProps.errorComponent`: it replaces every SDK error, "Question not found" included: keep it generic, "This chart couldn't load" and, inside a `Retryable`, "Try again", never the server's `message`, which the diagnostics feed keeps (`data-app`, _The diagnostics feed_); use no data hooks.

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
- **Still yes when the app would compute the values** from a query's rows (a rate, a share, a net amount): a question draws only what it returns, so get them as a column or a metric in the Library (`data-app-data`) and draw that question.
- **No:** Metabase can't draw it, or its version would change how a reader understands the data: scorecards, timelines, calendar grids, one visual no single question returns, values only the app can compute (they depend on the viewer's choices in a way no column carries), or a widget the user asked to have drawn without Metabase. A request that the app look like a design, a brand or another app is not that request. Draw it from `useMetabaseQuery` rows, with SVG or a chart library the app already has.
- A table must be a `StaticQuestion` with `visualization: "table"` when there is no row button and no cell Metabase's table can't draw. Only rows that carry buttons, or cells that draw a component of your own, make it a table of your own from `useMetabaseQuery` rows.
  - `"table.columns": tableColumns(shown, hidden)` (`src/kit/charts.ts`) shows some of a question's columns; on a phone (`useNarrow()`) move one it can do without to `hidden` rather than scroll. A ranked list of entities starts from the entity's own table, so one with no rows can appear.
  - A column of money takes `column_settings: moneyColumns(["amount"], "USD")` beside `"table.columns"`.
  - Metabase's table draws a plain bar per row (`column_settings: { '["name","waiting"]': { show_mini_bar: true } }`) and tints a cell by a rule (`table.column_formatting`). Its names come from a join in the query, never an id the app maps in React.
  - A `<table>` of your own earns its place with a control on its rows or a cell drawn by a component of your own (a bar with a mark at its threshold, a toned chip); `npm run check:design` fails one with neither.
- A table the user picks a row from, to drive another panel, is drawn from `useMetabaseQuery` rows with a button per row: an SDK question reports no row click.
- A KPI is `scalar`, `smartscalar`, `gauge` or `progress` — on a question filtered at runtime to one bucket, `scalar` (a `smartscalar` loses its comparison); put what Metabase doesn't draw (a caption, stars) beside it.
- `InteractiveQuestion`: pass `isSaveEnabled={false}`, and `title={false}` in a panel with its own heading. Children replace its layout: `<InteractiveQuestion card={card}><InteractiveQuestion.QuestionVisualization height={360} /></InteractiveQuestion>` is the chart alone.

**Chart settings.** Every `bar`, `line`, `area`, `combo` and `row` card takes `visualizationSettings: chartSettings({ measure, xTitle, yTitle, dates, series })` from `src/kit/charts.ts`, and `npm run check:design` fails a chart card without settings:

- `measure` is the result column the chart draws: the aggregation's `name` when the query gives one (`aggregations.count({ name: "requests" })` is `requests`), else Metabase's own (`count`, `sum`, `avg`). It takes the look's accent; Metabase otherwise colors a series by a hash of its column's name, a different hue on each chart.
- `xTitle` and `yTitle` title the axes in words ("Orders", "Hour"), or `""` where the panel's title already says it. Metabase's own read "Ordered At: Day" and "Sum of Net Revenue".
- `dates: true` on a time axis shortens month and day names, so more ticks fit.
- A chart broken out by a category draws one series per value. List them, `values: ["approved", "pending", "rejected"]`: each takes its own hue of the look, where Metabase's hash puts two in one hue and paints "pending" red. A value whose name implies a hue takes it: `series: { lime: "green" }`, names from `CATEGORY_SEEDS` (`src/kit/palette.ts`). Green, amber and red mark a chip or a dot, never a series.
- Spread more keys over it for one chart: `{ ...chartSettings({ … }), "graph.y_axis.min": 0 }`.
- A chart by hour of day breaks out by the `hour-of-day` extraction, never the `hour` bucket, and adds `"graph.x_axis.scale": "ordinal"` and `column_settings: { '["name","<column>"]': { time_style: "h A" } }`: one labelled bar per hour, "10 AM". An `hour` bucket draws a time axis that labels a bar or two with a full timestamp.
- A money measure takes `currency: "USD"`, the data's currency.
- `dimensions` names the result columns it's drawn by (`["month", "status"]`): a released app doesn't guess them.

**Other visualization settings.** Add other keys only for a change the user asked for, to undo a default Metabase gets wrong (`visual-design.md`, _Chart defaults_), or `scalar.field` on a KPI whose first column isn't the number. The installed types decide what's legal: `rg -n "<key>|declare type .*VisualizationSettings" node_modules/@metabase/embedding-sdk-react/dist/index.d.ts`, never from memory.

- A `table` with two breakouts and one aggregation renders as a pivot when a breakout has at most 16 values; `{ "table.pivot": false }` keeps one row per group.
- A scalar shows the first column: with a key or breakout column first (a date on a month question), point it at the number with `{ "scalar.field": "avg_rating" }`.
- A header: `column_settings: { '["name","approvers"]': { column_title: "Approvers" } }`.

## Pages

No router library — it calls `history.pushState`, which the sandbox blocks. Wrap the app once in `<DataAppRouter>`, link with `<DataAppLink to="/customers/42">` (an `<a href>` that takes the usual anchor props), and read `{ pathname, navigate }` from `useDataAppLocation()`. There's no `useParams`: match `pathname` yourself. A page's own choices go in its path too, through `src/kit/route.ts`.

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

`npm run dev` only transpiles: run `npm run typecheck` after every round of edits and fix what it reports, and report the result, errors grouped by cause. Run `npm run check:design` and fix every FAIL. Search the changed files and fix what turns up: `card={{` (every `card` comes from `useMemo`), `row[0]` and `as unknown as` (rows are keyed by column name), `<select` for a list from a question (`data-app-filters`), `type="date"` and `new Date("` (a date string parsed as UTC) in a date filter, and `* 100` or a number followed by `%` in rendered text (`grep -nE '[0-9}]\s*%'`, then skip CSS sizes such as `"100%"`). Then release the app (`data-app`, _Release_), which passes the tests and reads the diagnostics feed after the e2e run.
