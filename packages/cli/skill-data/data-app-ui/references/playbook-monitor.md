# Playbook: Monitor

A screen people check to see whether anything is wrong right now, then drill into what is: stockouts by store, slow prep times, late deliveries, stores behind target.

**Fits when** the request says monitor, live, ops, status, health, "at a glance", a dashboard for a team, or asks whether anything is late, low or failing. Not when each item needs a decision made in the app (Desk).

**The job:** answer "is anything wrong?" first, show what is worst first, and let the user drill into the rows behind it and act there. The playbook fixes the job, the regions and the floor; how the regions sit is yours to compose for this request.

**The bar: fewer, truer figures.** One lead figure, one supporting chart and one table. A wall of KPI tiles, gauges or sparklines is what this playbook exists to replace.

## Regions and their states

| Region               | Job                                                                                                                                                       | States                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Lead panel (PRIMARY) | The request's question, answered: the lead figure (how many need action, how many to watch), then each item worst first, its number beside its threshold. | Good news said plainly ("Every store is stocked"); a skeleton at its height; an error. |
| Header               | The title, the period the data covers ("Latest day in the data: May 1, 2026"), and one sentence from it.                                                  | Left out while loading.                                                                |
| Supporting chart     | The one measure that explains the exceptions over time, as a Metabase chart in the form the data calls for.                                               | A skeleton at the chart's height; "No orders that day"; a plain error.                 |
| Table                | Every entity with its status, value, threshold and change, sorted by status, a row opening the drill.                                                     | "No stores match these filters" with a reset; a plain error.                           |
| Drill                | The rows behind the picked item: its orders, its stock lines, its history, and the action on it (flag, reorder).                                          | "Pick a store to see its orders" until one is picked.                                  |

**Form first.** One value is a `Stat` in the lead panel, never a one-bar chart. A series over time is a line. Parts of a whole are a stacked bar, never a pie. More than about seven categories is the table, or a sorted bar.

## Compositions

Sketch two or three for this request in `BRIEF.md`, adapting these, then pick the one that fits the job best and run the mirror test on it. For example:

- **Bar and drill.** The lead panel across two thirds with the drill beside it, the supporting chart and the table below. Wins when a handful of items are wrong on a typical day.
- **Table first.** The lead panel as a band, then the table of every entity sorted by status; a picked row opens the drill under it, and the chart sits in the drill. Wins with many entities and several measures each.
- **Timeline.** The lead panel, then the day as one line chart by hour with the exceptions marked on it, the table under it. Wins when when something went wrong matters as much as where.

## Start from

`LeadPanel` (`question`, `items` toned by `toneFor`, `okTitle`, `onSelect`); `PageHeader`; `Stat`; `Panel`, `QueryPanel`, `ChartFrame` with `StaticQuestion`; a table question in a `ScrollArea`; `StatusDot`, `Pill`, `Delta`, `Swatch`; `ActionPanel` in the drill.

## Checklist

- The lead panel's question comes from the request, and every threshold from the request or the data's meaning, never invented.
- The worst item is the first thing read, with its number and its threshold side by side.
- "Latest" or "today" means the latest complete period in the data, named on the page.
- One supporting chart, a Metabase question; a sparkline only in a table row.
- No row of headline tiles leads the page: the lead panel does.
