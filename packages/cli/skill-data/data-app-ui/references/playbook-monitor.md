# Playbook: Monitor

## The job

A page people check to see how things are going and whether anything is wrong, then drill into what is: sales by region, open escalations, slow response times, late invoices, regions behind target.

**Pick it when** the request says monitor, dashboard, overview, live, ops, status, health or "at a glance", or asks how something is trending or whether anything is late, low or failing. Not when each item needs a decision made in the app (Desk). For example:

- "A dashboard for account managers to see how their accounts are doing."
- "A live operations view: sign-ups today, escalations, response times."
- "Show me how the business is going, and which regions need attention."

## Information design

The page answers these, top to bottom:

1. **How are we doing?** The 3 or 4 headline numbers for the period, each with its change from the previous period.
2. **Where is it heading?** The main measure over time.
3. **What drives it?** The measure broken down by the subjects the data holds, such as its regions, its products and its customers, a section for each, each with two charts of different kinds.
4. **What needs attention?** The exceptions, worst first, each with its number against its threshold, and the detail one click away.

## Reference layout

Metabase's reference monitor app is this structure: one page with no nav, the month picker alone on the top bar's right, a title and the sentence naming the month and the charts' window, switch tiles over the trend, then sections by subject (Regions, What sold, Reviews) on a #F4F4F2 page.

```
Top bar     [mark] App name                                       ‹ [ Apr 2026 ⌄ ] ›
Header      title · one sentence naming the period and the window the charts cover
KPI row     [ KPI ] [ KPI ] [ KPI ] [ KPI ]     value, change; a tile picks the trend's measure
Trend       [ the picked measure over time, full width, ~320px              ]
Section     Subject one   [ chart ]  [ chart of another kind, or its ranked table ]
Section     Subject two   [ chart ]  [ chart of another kind ]
Exceptions  [ table: worst first, 10 rows, a row opens its detail in a drawer ]   last, after every chart
```

| Region     | Anatomy                                                                                                                                                                                                                                                                                                                                                                                                                                                                | States                                                                     |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Header     | The title and one sentence from the data (`summarySentence`) that names the period and the window the charts cover (`formatSpan`). The period picker sits alone on the top bar's right; a dimension filter the request asks for (`data-app-filters`) goes at the header's right.                                                                                                                                                                                       | The sentence is left out while loading.                                    |
| KPI row    | 3 or 4 tiles, each a value at about 28px in tabular numerals and its change against the previous period, toned by `changeTone`. When they share the trend's time axis, as a monitor's usually do, they are switch tiles, buttons with `aria-pressed`, that pick the measure the trend draws.                                                                                                                                                                           | A skeleton at its height; a 0 is a clause in the header sentence, no tile. |
| Trend      | A `StaticQuestion` in a `ChartFrame`: a `line` with `fitted: true` by day, week or month, ending at the last complete period. A target or the previous period as a second series. When the KPIs share its time axis, the KPI row picks the measure it draws, and its title names the pick.                                                                                                                                                                             | A skeleton at the chart's height; "No orders in this period"; an error.    |
| Sections   | A section per subject the data holds, named after it, with two regions side by side, each a `StaticQuestion` of a different kind (`visual-design.md`, _Which chart_): a sorted `row` of the top or bottom with its values, a `scatter` of two measures per entity, a `pie` of a few parts, a Metabase table with "Lowest / Highest" in its head. A breakdown whose bars come out nearly equal is a non-finding: say so in the section's note and chart something else. | As the trend.                                                              |
| Exceptions | Last on the page, after every chart. The rows behind the bad news, worst first: a Metabase table with `show_mini_bar` on the measure, or, when a row opens its detail or takes an action, a table of rows to act on (`layout-blocks.md`): the row's identity in one cell, the measure that put it there with a bar and a mark at the target, and a framed "Open".                                                                                                      | "Every region is on target" as good news; "None match these filters".      |

**Variations that keep the signature**, for `BRIEF.md`: put the trend and one breakdown side by side at 2fr and 1fr when the trend is short; make the trend a `combo` of the measure and its target when the request names a target; swap a breakdown for small multiples (a few small charts on one scale) when regions' shapes over time differ.

**Components to name in the System:** the KPI tile (status or switch; pressed, missing), the region that frames a chart (its title, its note, its control), the section heading, the period picker (a step back, a `<select>` of whole periods, a step on), and the exceptions row if the table is your own. Charts are `StaticQuestion` in `ChartFrame`; `QueryPanel` around each query.

## Aesthetic direction

Calm and numerical: white cards on the near-neutral page, the lead (KPI row and trend) 16px apart, then sections by subject 48px apart with their regions 16px apart, cards in a row at one height. The accent is the trend's series, the selected filter and the primary action; the second hue is the second series. KPI values at 28px in tabular numerals, the change under each in its tone. Status color lives in the exceptions table's bars, nowhere else. Charts read without a legend where one series makes it obvious.

## Signature

A KPI row over three or more Metabase charts, with the exceptions table under them. `npm run check:design` fails a monitor with fewer than 3 charts. Also check:

- The KPI row's numbers, the trend and every section cover the same period, named on the page, ending at the last complete period. A section on another span (all time, the last stock count) says so in its `meta`.
- A KPI row of 3 or 4 tiles leads, over the trend.
- Tables come last: the exceptions table and any full-width table sit after every chart, at the bottom. Its rows hold few columns, the identity in one cell, and no date or figure wraps. Rows people work through one by one make the page a desk (`playbook-desk.md`), whose queue leads.
- Every threshold in the exceptions comes from the request or the data's meaning, never invented.
- Exceptions ranked by an average (slowest prep, lowest rating) aren't led by rows of one or two orders: rank by the volume behind it, or show each row's count beside its average (_Chart defaults_ in `visual-design.md`).
- The exceptions table shows 10 rows a page with its count; rows that share a name say what tells them apart.
