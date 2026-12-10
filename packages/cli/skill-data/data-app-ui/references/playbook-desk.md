# Playbook: Desk

## The job

A queue of things that each need a decision: refunds to approve, reorder requests to approve or reject, renewals to prepare, stores to follow up. The user clears it a row at a time, with the numbers behind each decision in view.

**Pick it when** the request names a queue, a review, approve, reject, triage, reconcile, follow up, or a decision per item. Not when items are checked at a glance and acted on elsewhere (Monitor), or when they move through stages (Board). For example:

- "An app to approve or reject pending reorder requests."
- "Review refund requests and decide each one."
- "Follow up with the stores that missed their checks."

## Information design

The page answers these, top to bottom:

1. **How big is the queue?** How many wait, how old the oldest is, how much they add up to.
2. **What is the queue made of, and is it growing?** Two charts: what waits by store, product or reason, and how the queue has moved over time.
3. **Which one next, and what do I decide?** The rows, most urgent first, each with the facts that decide it (how short the store is, how long the request has waited) and its decisions in the row.
4. **What else should I know about this one?** Only when a row needs more than its columns: its record and history, in a drawer.

## Reference layout

```
Header       title · "18 requests wait, from 7 stores"                   [Store]
KPI strip    [ waiting ] [ oldest ] [ total value ] [ decided this week ]
Queue 2fr    [ 3 selected      [Approve selected] Clear ]   Charts 1fr [ what waits ]
             [ ☐ row · facts · ▬▬ urgency · ✓ Approve  ✕ Reject ]            [ in and decided ]
             1–10 of 48  ‹ ›
             a drawer opens on Details, only when a row needs more
Phone        KPI strip, the queue, then the charts
```

| Region       | Build it from                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | States                                                                                                                                   |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Header       | `PageHeader` with `summarySentence`, and one filter (`data-app-filters`).                                                                                                                                                                                                                                                                                                                                                                                                              | Left out while loading. A zero is a clause: "Nothing waits for approval".                                                                |
| KPI strip    | A `StatStrip` of 3 or 4 `Stat`s about the queue. When they are measures of the queue's rows, they can be switch tiles that pick the one the table sorts by.                                                                                                                                                                                                                                                                                                                            | A skeleton at its height.                                                                                                                |
| Charts       | Two `Panel`s beside the queue in a `PanelGrid lead` (the queue's panel first), each a `StaticQuestion` about 200px high: a sorted `row` of what waits, and a `line` or stacked `bar` of requests in and decided over time.                                                                                                                                                                                                                                                             | A skeleton at the chart's height; an error.                                                                                              |
| Action table | The PRIMARY region: an `ActionTable` from `useMetabaseQuery` rows, most urgent first, the facts that decide each row as columns (the urgency as an `InlineBar`), `actions` with one quiet `Button` per decision, in its tone (`tone="positive"` for Approve, `"negative"` for Reject) and named for its row, `rowName` for the row's own controls, and `bulkActions` for the decision most rows get. A status column only when rows differ in it. `onOpen` only when a row needs more. | "No requests waiting" as good news; "None match these filters" with a reset; each decision's result in words, the row leaving the queue. |
| Drawer       | A `Drawer` with a `RecordPane`: the row's facts, its history as a small chart, the same decisions.                                                                                                                                                                                                                                                                                                                                                                                     | Closed until a row's Details is clicked: it takes no space.                                                                              |

**Variations that keep the signature**, for `BRIEF.md`: when there are only a handful at a time, lay the rows out as decision cards beside the charts, each with its own buttons; when each decision needs a note or a quantity, put a small `Field` in the row before its button; when the trend explains the queue best, put the queue-over-time chart across the width under the queue; when the request asks what the picked row holds (its history, its deliveries), that is a detail pane beside the queue in place of the Drawer, opened on the most urgent row.

**Start from:** `StaticQuestion` in a `ChartFrame` inside a `Panel`; `PanelGrid`; `StatStrip` of `Stat`; `PageHeader` with `summarySentence`; `ActionTable` with `actions` (each a `Button` running an action from `data-app-actions`) and `onOpen`; `Drawer` with `RecordPane` and `FactGrid`; `Pill` with `toneFor`, `Avatar`, `Swatch`, `Delta`; `QueryPanel` around each query.

## Aesthetic direction

A work surface: the table is the largest card and reads like a ledger, 14px rows with tabular numbers right-aligned, a hairline between rows and none between columns. A row's decisions are quiet buttons of one size, each in its tone; the accent fills only the bulk bar's button and the drawer's, so ten filled buttons never stack down the page. The queue starts on the first screen, right under the KPI strip; the charts sit beside it, short, or under it on a phone. The urgency bar and the chips on the rows that differ carry the color; the rest of the row stays ink on white.

## Signature

A table whose rows carry their own decisions, right under a KPI strip, with two charts beside it. `npm run check:design` fails a desk without an action table (`ActionTable` with `actions`, or a table with a button in each row) and any app page with fewer than 2 Metabase charts. Also check:

- The first rows are the ones that matter most, and each shows why it is in the queue.
- A detail pane opens with a row picked, never on an empty "Pick a row".
- A decision runs an action and the row leaves the queue or changes status; nothing changes only in local state.
- After a decision, a status line (`role="status"`) says what was decided, in words ("Approved 40 kg of tapioca pearls for Downtown"), with an Undo that runs the action back, the row's earlier status for an update; and the rows decided this session stay one click away (a `Segmented` "Pending / Decided"), so a wrong click is put right in the app.
- The table shows 10 rows a page with its count; rows that share a name say what tells them apart.
- The facts that decide a row are in the row: a request to reorder shows how short the store is, not only what it asked for.
- At 390px each row of the `ActionTable` stacks, with its decisions full width under it, and nothing overflows the page.
