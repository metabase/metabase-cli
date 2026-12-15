# Playbook: Monitor

## The job

A page people check to see how things are going and whether anything is wrong, then drill into what is: sales by region, open escalations, slow response times, late invoices, regions behind target.

**Pick it when** the request says monitor, dashboard, overview, live, ops, status, health or "at a glance", or asks how something is trending or whether anything is late, low or failing. Not when each item needs a decision made in the app (Desk). For example:

- "A dashboard for account managers to see how their accounts are doing."
- "A live operations view: sign-ups today, escalations, response times."
- "Show me how the business is going, and which regions need attention."

## Information design

The page answers these, in the order its user asks them:

1. **How are we doing?** The 3 or 4 headline numbers for the range, each with its change from the range before it, as long.
2. **Where is it heading?** The main measure over time.
3. **What drives it?** The measure broken down by the subjects the data holds, such as its regions, its products and its customers, a section for each, each with two charts of different kinds.
4. **What needs attention?** The exceptions, worst first, each with its number against its threshold, and the detail one click away.

## One way to build it

A default tree. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
Retryable
└─ AppShell › RangeBar
   ├─ Lead
   │  ├─ PageHeader
   │  ├─ KpiRow › KpiTile
   │  └─ ChartCard › Chart
   ├─ Section › ChartCard › Chart
   └─ Section › DataTable, its rows' action; with none, ChartCard › Chart({ tableRows: 10 })
```

## Signature

The headline numbers with their change, the main measure over time, and the exceptions, worst first. When the data has rows people decide on, the exceptions carry their action: each row's Approve or Flag, run through `useAction`. `npm run check:design` fails a monitor built for a request with no job, or whose app defines an action, that runs no action (`dashboard-action`), and, like every page that reports, one that draws fewer than two Metabase charts. Also check:

- The KPI row's numbers, the trend and every section cover the same range, named on the page, ending at the last complete period. A section on another span (all time, the last stock count) says so in its caption.
- Rows people work through one by one make the page a desk (`playbook-desk.md`), whose queue leads.
- Every threshold in the exceptions comes from the request or the data's meaning, never invented.
- The figures follow the page's range: `resolveRange` gives the days they cover, each KPI's change compares with `previous`, the range before it (none for All time), and the trend runs by `trendUnit` over `trend`'s whole buckets, its `Chart` given `window`. `check:render` fails a monitor whose figures cover a span with no range bar or period picker near the top (`missing-picker`), and one whose period or trend ends partway through the data (`partial-period`).
- A breakdown whose bars come out nearly equal is a non-finding: say so and chart something else.
- A scatter plots two measures that can differ, never profit against revenue, a straight line by construction.
- Money reads as money in a tile (`formatMoney`), on a chart's axis (`chartSettings`' `currency`) and in a Metabase table's cells (`moneyColumns`).
