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
3. **What drives it?** The measure broken down two ways: by store, by product, by channel, by hour.
4. **What needs attention?** The exceptions, worst first, each with its number against its threshold, and the detail one click away.

## Reference layout

```
Header      title · one sentence from the data                 [Period] [Store]
KPI row     [ KPI ] [ KPI ] [ KPI ] [ KPI ]     value, change vs previous period
Trend       [ the main measure over time, full width, ~320px                 ]
Breakdowns  [ breakdown chart ]                [ breakdown chart ]
Exceptions  [ table: worst first, 10 rows, a row opens its detail in a drawer ]
```

| Region     | Build it from                                                                                                                                                                                                                                                                                                                          | States                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Header     | `PageHeader`: the title, one sentence from the data (`summarySentence`), and the filters on the right: the period and one dimension (`data-app-filters`). Name the period the data covers.                                                                                                                                             | The sentence is left out while loading.                                    |
| KPI row    | A `StatStrip` of 3 or 4 `Stat`s, each with a `Delta` against the previous period; or `smartscalar` questions at about 120px.                                                                                                                                                                                                           | A skeleton at its height; a 0 is a clause in the header sentence, no tile. |
| Trend      | A `StaticQuestion` in a `ChartFrame` in a `Panel`: a `line` with `fitted: true` by day, week or month, ending at the last complete period. A target or the previous period as a second series. When the KPIs share its time axis, the KPI row picks the measure it draws (switch tiles), and its title names the pick.                 | A skeleton at the chart's height; "No orders in this period"; an error.    |
| Breakdowns | Two `Panel`s side by side in a `PanelGrid`, each a `StaticQuestion`: a sorted `bar` or `row` for one dimension, a stacked `bar` for parts of a whole over time.                                                                                                                                                                        | As the trend.                                                              |
| Exceptions | An `ActionTable` of the rows behind the bad news, worst first, the measure that put each row there as an `InlineBar` with a `marker` at the target, and `onOpen` opening a `Drawer` with the row's detail and its action. Rows that open nothing and draw no marker must be a `StaticQuestion` table instead, its bar `show_mini_bar`. | "Every store is on target" as good news; "None match these filters".       |

**Variations that keep the signature**, for `BRIEF.md`: put the trend and one breakdown side by side at 2fr and 1fr when the trend is short; make the trend a `combo` of the measure and its target when the request names a target; swap a breakdown for small multiples (a few small charts on one scale) when stores' shapes over time differ.

**Start from:** `StaticQuestion` in a `ChartFrame` inside a `Panel`; `PanelGrid` inside a `Section` per subject; `StatStrip` of `Stat` with `Delta`, or of switch tiles; `PeriodStepper` for one period at a time; `PageHeader`; `ActionTable` with `InlineBar` and `onOpen`; `Drawer`; `Pill` with `toneFor`, `StatusDot`; `QueryPanel` around each query.

## Aesthetic direction

Calm and numerical: white cards on the near-neutral page, the lead (KPI row and trend) 16px apart, then `Section`s by subject 48px apart with their panels 16px apart, cards in a row at one height. The accent is the trend's series, the selected filter and the primary action; the second hue is the second series. KPI values at 28px in tabular numerals, the change under each in its tone. Status color lives in the exceptions table's bars, nowhere else. Charts read without a legend where one series makes it obvious.

## Signature

A KPI row over three or more Metabase charts, with the exceptions table under them. `npm run check:design` fails a monitor without a KPI row (a `StatStrip`, or 3 or more `Stat`s or KPI questions) or with fewer than 3 charts. Also check:

- The KPI row's numbers and the trend cover the same period, named on the page, ending at the last complete period.
- Every threshold in the exceptions comes from the request or the data's meaning, never invented.
- The exceptions table shows 10 rows a page with its count; rows that share a name say what tells them apart.
