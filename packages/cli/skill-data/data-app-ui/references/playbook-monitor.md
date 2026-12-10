# Playbook: Monitor

A screen people check to see whether anything is wrong right now, then drill into what is: stockouts by store, slow prep times, late deliveries, stores behind target.

**Fits when** the request says monitor, live, ops, status, health, "at a glance", a dashboard for a team, or asks whether anything is late, low or failing. Not when each item needs a decision made in the app (Desk).

**The job:** answer "is anything wrong?" first, show what is worst first, and let the user drill into the rows behind it and act there. The playbook fixes the job, the regions and the floor; how the regions sit is yours to compose for this request.

**The bar: fewer, truer figures.** One lead figure, then only what the composition needs: a chart, a ranked list, small multiples. A wall of KPI tiles, gauges or sparklines is what this playbook exists to replace.

## Regions and their states

| Region               | Job                                                                                                                                                       | States                                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Lead (PRIMARY)       | The request's question, answered: the lead figure (how many need action, how many to watch), then each item worst first, its number beside its threshold. | Good news said plainly ("Every store is stocked"); a skeleton at its height; an error.                          |
| Header               | The title, the period the data covers ("Latest day in the data: May 1, 2026"), and one sentence from it.                                                  | Left out while loading.                                                                                         |
| Chart                | The measure that explains the exceptions, as a Metabase chart in the form the data calls for: over time, against a target, or one small chart per entity. | A skeleton at the chart's height; "No orders that day"; a plain error.                                          |
| Ranked list or table | The entities worst first, each with its status, value, threshold and change: 10 rows, then "Show N more". Names that repeat get what tells them apart.    | "No stores match these filters" with a reset; a plain error.                                                    |
| Drill                | The rows behind one item: its orders, its stock lines, its history, and the action on it (flag, reorder).                                                 | Open on the worst item when the page loads, or left out until something is picked: never a "Pick a store" pane. |

**Form first.** One value is a `Stat` in the lead, never a one-bar chart. A series over time is a line. Parts of a whole are a stacked bar, never a pie. More than about seven categories is the table, or a sorted bar.

## Compositions

Every monitor drifts to the same page: a question card with two big numbers, a "Pick a store" pane beside it, a line chart, then a long table. That is the habit this section exists to break: if your sketch is that page, start again. Sketch two or three of these for this request in `BRIEF.md`, adapting them, then pick the one whose "wins when" matches the job and run the mirror test on it:

- **Projection over actions.** The chart leads, full width: the measure so far this period, where it will land at this pace, and the target. Under it an action bar of the two or three things to do about it, each with how many items it covers. The ranked list folds below. Wins when the question is "will we make it?": a target, a period end, a forecast.
- **Chart over decision cards.** A short chart of the measure with the exceptions marked, then one card per item that needs a call today (three to six), each with its number against its threshold, why, and its own action. No table on the first screen. Wins when a few items each need a different decision.
- **Lead beside a ranked list.** A narrow lead column with the answer and the counts, beside one ranked list of the entities worst first; a row opens its drill in place, under the row. No chart unless it explains the ranking. Wins when the job is triage down a long list and when it happened doesn't matter.
- **Small multiples.** One small chart per entity (6 to 12), on one shared scale, sorted worst first, each titled with its number against the threshold; the worst one's drill is open below the grid. Wins when the entities' shapes over time differ and the user compares shapes, not totals.
- **Timeline.** The lead as a band, then the day as one chart by hour with the exceptions marked where they happened, the ranked list under it. Wins when when something went wrong matters as much as where.

## Start from

`LeadPanel` (`question`, `items` toned by `toneFor`, `okTitle`, `onSelect`); `PageHeader`; `Stat`; `Panel`, `QueryPanel`, `ChartFrame` with `StaticQuestion`; `ListPane` with `limit={10}`, or a table in a `ScrollArea` paged by `useShowMore(rows, 10)`; `StatusDot`, `Pill`, `Delta`, `Swatch`; `ActionPanel` in the drill. Hold the picked id as `useState<number | null>(null)` and draw `picked ?? worst`, so the drill opens on the worst item.

## Checklist

- The lead panel's question comes from the request, and every threshold from the request or the data's meaning, never invented.
- The worst item is the first thing read, with its number and its threshold side by side.
- "Latest" or "today" means the latest complete period in the data, named on the page.
- Charts are Metabase questions; a sparkline only in a table row.
- No row of headline tiles leads the page: the lead does.
- The composition is one of the sketches above, adapted, not the habit page.
- The drill opens on the worst item, or takes no space until something is picked.
- A list or table shows 10 rows, then "Show N more"; rows that share a name say what tells them apart, or are grouped.
