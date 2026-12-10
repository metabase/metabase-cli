# Playbook: Desk

A list of things that each need a decision, beside the record the user opens to make it: refunds to approve, renewals to prepare, orders to reconcile, stores to follow up.

**Fits when** the request names a queue, a review, approve, triage, reconcile, follow up, or a decision per item. Not when items are checked at a glance and acted on elsewhere (Monitor), or when they move through stages (Board).

**The job:** clear the list one record at a time, with what's needed to decide in view. The playbook fixes the job, the regions and the floor; how the regions sit is yours to compose for this request.

## Regions and their states

| Region         | Job                                                                                                                                    | States                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Header         | The title and one sentence from the data: "7 refunds wait for approval; the oldest is 4 days old".                                     | Left out while loading. A zero is a clause: "Nothing waits for approval".                                  |
| List (PRIMARY) | Items sorted by what matters most, each with its mark, its name, why it is on the list, a toned status and its key number.             | Skeleton rows; "No refunds waiting" as good news; "No refunds match these filters" with a reset; an error. |
| Record         | The open item: its status, why it is on the list, 4 to 6 facts that decide it, and its recent history as a small chart or a sparkline. | Opens on the first item in the list when the page loads; never a "Pick a refund" pane.                     |
| Action         | The decision: its inputs and one primary button that says what happens.                                                                | Disabled while it runs, the result in words, a plain error; the list updates after it.                     |

## Compositions

Sketch two or three for this request in `BRIEF.md`, adapting these, then pick the one that fits the job best and run the mirror test on it. For example:

- **List, receipt, checklist.** Three panes left to right: the list of refunds, the picked order drawn as a receipt, and a checklist of what to confirm with the decision under it; they stack under 900px. Wins when each decision checks the same few things against one document.
- **Chart over decision cards.** A chart of the measure behind the decisions (pause requests by week), then the few items waiting as cards side by side, each with its facts and its own Approve and Decline. Wins when there are a handful at a time and the trend explains them.
- **Table and record.** A full-width table of every item, sortable by its numbers (rows from `useMetabaseQuery`, a button per row), and the record opening under it. Wins when the user compares items on several numbers before opening one.

## Start from

`PageHeader` with `summarySentence`; `ListPane` of `ListRow` (`mark`, `reason`, `badge`, `value`); `RecordPane` (`status`, `reason`, `facts`, `trend`, `action`); `ActionPanel` with `Field` and `Button`; `Pill` with `toneFor`, `Avatar`, `Swatch`, `Delta`, `Sparkline`; `QueryPanel` around each query; `ScrollArea` around a table. Arrange them in your own grid with `minmax(0, …)` columns.

## Checklist

- The first rows are the ones that matter most, and each says why it is on the list.
- Names, never ids; each status a toned pill with its words.
- The record opens on the first item and shows what decides it without scrolling at 1280px wide.
- The list shows at most 25 rows, then "Show N more"; rows that share a name say what tells them apart, or are grouped.
- The action names what it runs and saves, and the list reflects the decision.
- At 390px the list and the record stack, and nothing overflows the page.
