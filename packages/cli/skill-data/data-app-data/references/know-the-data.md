# Know the data first

Read the data before you plan the app. `SKILL.md`, _Know the data first_, holds the short form of these rules.

- Before planning, read each table once with a read-only `mb query` of MBQL, each date column's `min` and `max`, and each name column's `distinct` against `count`. Take the field ids from `src/metabase.schema.ts` where the app has one, and otherwise from `mb table fields`. The read is for planning only (which grain fits the span, which names repeat, which tables are empty); the app reads its own dates live, from a question for the date column's `max` (`data-app-filters`, _Date ranges_).
- Anchor every window to the data's last date with `completeWindow` from `src/kit/periods.ts`, never to today: the data may end months ago, and `time-interval` or "last 30 days" then returns nothing.
- When the data stops before today, treat its last date as today: count an age, a lateness or a status such as "not started" from that date, never from the clock.
- Trends start and end at complete periods: a partial first or last month plots as a cliff.
- When names repeat (`distinct` below `count`), break out and list by id, and show a second identifier beside the name (city, region).
- A headline number and the breakdown under it come from the same question or the same filters, so they reconcile.
- A KPI that comes back `null` is a query to fix, not a "–" to ship.
- Show values with `src/kit/format.ts` (`formatMoney`, `formatNumber`, `formatPercent`, `formatSigned`, `formatDay`, `formatWindow`), so an empty value reads `–` everywhere. They write US English, and money in US dollars.
