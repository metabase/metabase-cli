# Playbook: Monitor

## The job

A page people check to see how things are going and whether anything is wrong, then drill into what is: sales by store, stockouts, slow prep times, late deliveries, stores behind target.

**Pick it when** the request says monitor, dashboard, overview, live, ops, status, health or "at a glance", or asks how something is trending or whether anything is late, low or failing. Not when each item needs a decision made in the app (Desk). For example:

- "A dashboard for area managers to see how their stores are doing."
- "A live operations view: sales today, stockouts, prep times."
- "Show me how the business is going, and which stores need attention."

## Information design

The page answers these, top to bottom:

1. **How are we doing?** The 3 or 4 headline numbers for the period, each with its change from the previous period.
2. **Where is it heading?** The main measure over time.
3. **What drives it?** The measure broken down by the subjects the data holds, such as its stores, its products and its customers, a `Section` for each, each with two charts of different kinds.
4. **What needs attention?** The exceptions, worst first, each with its number against its threshold, and the detail one click away.

## Reference layout

Metabase's sample data app for a boba network is this structure: one page with no nav, the month picker alone on the top bar's right, a title and the sentence naming the month and the charts' window, switch tiles over the trend, then sections by subject (Stores, What sold, Reviews) on a #F4F4F2 page.

```
Top bar     [mark] App name                                       ‹ [ Apr 2026 ⌄ ] ›
Header      title · one sentence naming the period and the window the charts cover
KPI row     [ KPI ] [ KPI ] [ KPI ] [ KPI ]     value, change; a tile picks the trend's measure
Trend       [ the picked measure over time, full width, ~320px              ]
Section     Subject one   [ chart ]  [ chart of another kind, or its ranked table ]
Section     Subject two   [ chart ]  [ chart of another kind ]
Exceptions  [ table: worst first, 10 rows, a row opens its detail in a drawer ]   last, after every chart
```

| Region     | Build it from                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | States                                                                     |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Header     | `PageHeader`: the title and one sentence from the data (`summarySentence`) that names the period and the window the charts cover (`formatSpan`). The period is a `PeriodStepper` in `AppShell`'s `period`, alone on the top bar's right; a dimension filter the request asks for (`data-app-filters`) goes in `PageHeader`'s `actions`.                                                                                                                                           | The sentence is left out while loading.                                    |
| KPI row    | A `StatStrip` of 3 or 4 `Stat`s, each with a `Delta` against the previous period. When they share the trend's time axis, as a monitor's usually do, they are switch tiles that pick the measure the trend draws.                                                                                                                                                                                                                                                                  | A skeleton at its height; a 0 is a clause in the header sentence, no tile. |
| Trend      | A `StaticQuestion` in a `ChartFrame` in a `Panel`: a `line` with `fitted: true` by day, week or month, ending at the last complete period. A target or the previous period as a second series. When the KPIs share its time axis, the KPI row picks the measure it draws (switch tiles), and its title names the pick.                                                                                                                                                            | A skeleton at the chart's height; "No orders in this period"; an error.    |
| Sections   | A `Section` per subject the data holds, named after it, with two `Panel`s in a `PanelGrid`, each a `StaticQuestion` of a different kind (`visual-design.md`, _Which chart_): a sorted `row` of the top or bottom with its values, a `scatter` of two measures per entity, a `pie` of a few parts, a Metabase table with a `Segmented` "Lowest / Highest". A breakdown whose bars come out nearly equal is a non-finding: say so in the section's `meta` and chart something else. | As the trend.                                                              |
| Exceptions | Last on the page, after every chart. An `ActionTable` of the rows behind the bad news, worst first, the measure that put each row there as an `InlineBar` with a `marker` at the target, and `onOpen` opening a `Drawer` with the row's detail and its action. Rows that open nothing and draw no marker must be a `StaticQuestion` table instead, its bar `show_mini_bar`.                                                                                                       | "Every store is on target" as good news; "None match these filters".       |

**Variations that keep the signature**, for `BRIEF.md`: put the trend and one breakdown side by side at 2fr and 1fr when the trend is short; make the trend a `combo` of the measure and its target when the request names a target; swap a breakdown for small multiples (a few small charts on one scale) when stores' shapes over time differ.

**Start from:** `StaticQuestion` in a `ChartFrame` inside a `Panel`; `PanelGrid` inside a `Section` per subject; `StatStrip` of `Stat` with `Delta`, or of switch tiles; `PeriodStepper` in `AppShell`'s `period` for one period at a time; `PageHeader`; `ActionTable` with `InlineBar` and `onOpen`; `Drawer`; `Pill` with `toneFor`, `StatusDot`; `QueryPanel` around each query.

## Aesthetic direction

Calm and numerical: white cards on the near-neutral page, the lead (KPI row and trend) 16px apart, then `Section`s by subject 48px apart with their panels 16px apart, cards in a row at one height. The accent is the trend's series, the selected filter and the primary action; the second hue is the second series. KPI values at 28px in tabular numerals, the change under each in its tone. Status color lives in the exceptions table's bars, nowhere else. Charts read without a legend where one series makes it obvious.

## Signature

A KPI row over three or more Metabase charts, with the exceptions table under them. `npm run check:design` fails a monitor without a KPI row (a `StatStrip`, or 3 or more `Stat`s or KPI questions) or with fewer than 3 charts. Also check:

- The KPI row's numbers, the trend and every section cover the same period, named on the page, ending at the last complete period. A section on another span (all time, the last stock count) says so in its `meta`.
- Tables come last: the exceptions table and any full-width table sit after every chart, at the bottom. Rows people work through one by one make the page a desk (`playbook-desk.md`), whose queue leads.
- Every threshold in the exceptions comes from the request or the data's meaning, never invented.
- Exceptions ranked by an average (slowest prep, lowest rating) aren't led by rows of one or two orders: rank by the volume behind it, or show each row's count beside its average (_Chart defaults_ in `visual-design.md`).
- The exceptions table shows 10 rows a page with its count; rows that share a name say what tells them apart.
