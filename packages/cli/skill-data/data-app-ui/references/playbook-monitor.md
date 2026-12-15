# Playbook: Monitor

## The job

A page people check to see how things are going and whether anything is wrong, then drill into what is: sales by region, open escalations, slow response times, late invoices, regions behind target.

**Pick it when** the request says monitor, dashboard, overview, live, ops, status, health or "at a glance", or asks how something is trending or whether anything is late, low or failing. Not when each item needs a decision made in the app (Desk). For example:

- "A dashboard for account managers to see how their accounts are doing."
- "A live operations view: sign-ups today, escalations, response times."
- "Show me how the business is going, and which regions need attention."

## Information design

The page answers these, top to bottom:

1. **How are we doing?** The 3 or 4 headline numbers for the range, each with its change from the range before it, as long.
2. **Where is it heading?** The main measure over time.
3. **What drives it?** The measure broken down by the subjects the data holds, such as its regions, its products and its customers, a section for each, each with two charts of different kinds.
4. **What needs attention?** The exceptions, worst first, each with its number against its threshold, and the detail one click away.

## What makes it work

Taste that has served this job, yours to replace with your own.

- **Three Metabase charts or more.** The trend and two charts per subject give each question above its own picture; the floor asks for two.
- **The KPI tiles are the trend's switch.** One chart then answers the question each number raises, "how did it get here?", instead of four charts no one compares.
- **A section pairs two charts of different kinds.** One chart per subject reads thin, three crowd the row, and two of one kind say the same thing twice: a ranking beside a relation, or a split beside a trend, gives the subject two angles.
- **Tables come after the charts.** Tables are for checking, not reading: one near the top pushes the picture below the fold and makes the page a spreadsheet.
- **One accent, meaning "the measure you picked".** The picked tile, the trend's line and the range bar's pick take it; every other series keeps the look's chart colors, and status color lives in the exceptions alone.
- **The change line carries a sign and a tone.** "+4.2% vs the 3 months before", "−312 vs the 30 days before": the sign, with a real minus, says the direction to a reader who can't tell the colors apart, and the tone (`changeTone`, with `higherIsBetter: false` for a measure that should fall, such as escalations or response time) says whether that is good. No change, or none to compare, is `neutral`, never a 0% in green.
- **Captions** say what the title leaves out: the scope ("Top 10", "All time", "Every month, 1 to 5 stars"), how to read the chart ("One dot per region"), or the picked value. The title stays a noun phrase, and a card on another span than the page's says so in its caption.
- **A pie** reads best in a card beside a narrow chart: Metabase cuts its legend short in a wide or a cramped one; on a phone (`useNarrow`) the same question draws as a `row`, whose labels have room.
- **A scatter** plots two measures that can differ: never profit against revenue, which is a straight line by construction. No bubble size past about 15 points (`crowded-bubbles`).
- **Money** reads as money everywhere: a tile's value through `formatMoney` (`src/kit/format.ts`), a chart's axis and tooltips through `chartSettings({ …, currency: "USD" })` (`src/kit/charts.ts`), and a Metabase table's cells through `column_settings: moneyColumns(["amount"], "USD")`.

## One way to build it

A default layout. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

One page read top to bottom, in the template's parts (`components.md`):

```
Retryable
└─ AppShell(elevation: shadow, period: RangeBar)
   ├─ Lead
   │  ├─ PageHeader                      title · sentence with Num, LoadError inline when it fails
   │  ├─ KpiRow(3–4 KpiTile, switches)   label, value, change; the picked tile sets the trend's measure
   │  └─ ChartCard(caption: picked value) › Chart(trend, shows: measure, window)
   ├─ Section(pair) "Subject one"     ChartCard › Chart(tall) + ChartCard(control: SegmentedControl) › Chart
   ├─ Section(pair) "Subject two"     ChartCard › Split(Chart, Legend + FigureList) + ChartCard › Chart(compact)
   └─ Section(stack) "Exceptions"     DataTable(worst first) or ChartCard › Chart({ tableRows: 10 })   last
```

**What each part holds.**

- **`Retryable`** (`src/kit/ui.tsx`) wraps the page, so a failed chart or query offers "Try again".
- **`AppShell`.** The app's name and a mark drawn from the data's subject. Its `period` holds the `RangeBar`: 3 months by default, counted back from the data's last date (`resolveRange`). `check:render` asks a monitor whose figures cover a span for a range bar or a period picker in the top bar, and "Through Apr 2026" as text is neither (`missing-picker`). One page needs no tabs.
- **`Lead`** holds the header, the KPI row and the trend as one block, closer together than the sections.
- **`PageHeader`.** The title says what the page watches ("How the business is doing"), and the sentence (`summarySentence`, `formatSpan`) names the range the figures cover, its figures in `Num`. It never repeats a KPI. A dimension filter the request asks for (`data-app-filters`) goes in its `actions`.
- **`KpiRow`.** The 3 or 4 headline numbers for the range, each a `KpiTile` with its change from `previous`, the range before it; with no range before it (All time, or data that starts inside it), no change line. When they share the trend's time axis, as a monitor's usually do, each tile takes `pressed` and `onPress` and picks the measure the trend draws, and the row's `label` names what the pick drives; tiles of unlike things, such as open tickets and an average rating, stay status tiles. A number that is 0 or empty is no tile: it is a clause in the header's sentence.
- **Trend.** A `ChartCard` holding a `Chart` of size `trend` with `shows={measure}`, a `line` with `fitted: true` by `trendUnit` over `trend`'s whole buckets, so it ends at the last complete one, with `window={{ end: trend.lastDay, lastDate }}`. Its title names the pick ("Net revenue by week") and its caption the range's value ("Feb–Apr 2026: $482,190"). A target or the previous period as a second series.
- **Sections.** One `Section` per subject the data holds, named after it ("Regions", "Products", "Reviews"), each two `ChartCard`s of different kinds (`visual-design.md`, _Which chart_), each holding a `Chart` sized for it: a sorted `row` of the top or bottom with its values (`tall`), a `scatter` of two measures per entity (`tall`), a `pie` of a few parts in a `Split` beside its `Legend` and a `FigureList` of the figures that add up, a short bar chart (`compact`). A card's `summary` says in one sentence what its chart shows. A ranking's "Lowest · Highest" is a `SegmentedControl` in its card's `control`, flipping the question's `orderBy`. A breakdown whose bars come out nearly equal is a non-finding: say so in the card's caption and chart something else.
- **Exceptions.** The rows behind the bad news, worst first: a Metabase table, a `Chart` sized `{ tableRows: 10 }` in a `ChartCard`, with `show_mini_bar` on the measure, or, when a row opens its detail or takes an action, a `DataTable` whose `actions` are a framed `RowAction` ("Flag", "Approve") and a ghost "Open". Empty: "Every region is on target", as good news.

**Variations that keep the signature**, for `BRIEF.md`'s compositions: a `PeriodPicker` in the bar's place when the request reviews one period at a time ("a monthly review"); put the trend and one breakdown in a `Section` of layout `wide-narrow` when the trend is short; make the trend a `combo` of the measure and its target when the request names a target; swap a breakdown for small multiples (a few `compact` charts on one scale) when regions' shapes over time differ.

## Signature

The headline numbers with their change, the main measure over time, and the exceptions, worst first. When the data has rows people decide on, the exceptions carry their action: each row's framed Approve or Flag, run through `useAction`. `npm run check:design` fails a monitor built for a request with no job, or whose app defines an action, that runs no action (`dashboard-action`), and, like every page that reports, one that draws fewer than two Metabase charts. Also check:

- The KPI row's numbers, the trend and every section cover the same range, named on the page, ending at the last complete period. A section on another span (all time, the last stock count) says so in its caption.
- Rows people work through one by one make the page a desk (`playbook-desk.md`), whose queue leads.
- Every threshold in the exceptions comes from the request or the data's meaning, never invented.
