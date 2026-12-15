# Playbook: Monitor

A dashboard: a page people check to see how things are going, whether anything is wrong, and what to look at next. Sales by region, open escalations, response times, late invoices, regions behind target.

**Pick it when** the request says dashboard, monitor, overview, live, ops, status, health or "at a glance", or asks how something is trending or whether anything is late, low or failing. Not when each item needs a decision made in the app: that is an internal tool (Desk).

## Good practice

- **Lead with what changed.** The first screen answers "how are we doing?" with the few figures the reader checks, each against the period before it, so a number reads as better or worse rather than just big. A figure that is 0 or empty is a sentence ("Nothing is out of stock"), not a tile.
- **Show where it is heading.** The main measure over time, at a grain that fits the range, so a change reads as a trend rather than a blip.
- **Explain what drives it.** The measure broken down by the subjects the data holds (regions, products, customers), each in the chart that answers its question (_Which chart_ in `visual-design.md`). A breakdown that comes out nearly flat is a non-finding: say so in a line and chart something else.
- **Point at what needs attention.** The exceptions, worst first, each with its number against its threshold and the detail one click away. When the data has rows people decide on, each exception carries its action (Approve, Flag) through `useAction`: the reader acts where they notice.
- **One range for the page.** Every figure covers the range the page names, ending at the last complete period (`resolveRange`), with each change compared with the range before it. A region on another span says so in its note ("All time").
- **The form is yours.** How many figures lead, whether the trend is one chart or several, whether the exceptions are a table, a ranked bar or a map, what the page is called and how it is arranged: decide from this data and this reader, not from another dashboard.

## Floor

- A page with fewer than two Metabase charts (`check:design`: `chart-floor`).
- A period or trend that ends partway through the data, so a partial period reads as a collapse (`check:render`: `partial-period`), or figures over a span with no range or period control.
- A threshold the request or the data's meaning doesn't give.
- A scatter of two measures that can't differ, such as profit against revenue.
- Money that doesn't read as money: a figure without `formatMoney`, an axis without `chartSettings`' `currency`, a Metabase table without `moneyColumns`.
- Gauges or sparklines standing in for a chart Metabase can draw.
- Rows people work through one by one: that page is an internal tool, whose list leads.
