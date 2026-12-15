# Playbook: Desk

## The job

An internal app for a queue of things that each need a decision: refunds to approve, expense claims to approve or reject, variances to reconcile, accounts to follow up. The user works it one item at a time: pick the next, read it as the document it is, check it against the rules, decide.

**Pick it when** the request names a queue, a review, approve, reject, triage, reconcile, follow up, or a decision per item. Not when items are checked at a glance and acted on elsewhere (Monitor), or when they move through stages (Board). For example:

- "An app to approve or reject pending expense claims."
- "Review refund requests and decide each one."
- "Reconcile orders against their invoices."

## Information design

The page answers these, left to right:

1. **Which one is next?** The list, most urgent first, each row with why it is here.
2. **What is it?** The picked item drawn as its own document: the order as its receipt, the request as the slip it came on, the invoice beside what was ordered.
3. **Does it meet the rules?** A checklist of the rules the decision rests on, each worked out from the item's data.
4. **Decide.** The inputs the decision needs, then one button.

The header sentence carries the count and the headline: "9 requests to assess; the largest is $305 from Ravi Shah". How big the queue is and whether it grows fit a line in that sentence, or a small chart inside a stat, so the list itself leads.

## What makes it work

Taste that has served this job, yours to replace with your own.

An internal tool, quiet and exact: the instance's look (`visual-design.md`, section 2), white panels on hairlines on its near-white page, the record set like the paper it stands for. Color reads best kept to state: a rule not met, an amount over its threshold, the difference in a comparison, and the look's blue on the selection and the one primary. The desks that read best carry one domain object all the way through: the slip, the receipt, the ledger.

## One way to build it

A default layout. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
AppShell(elevation: hairline, width: full)
├─ PageHeader        title · "9 requests wait; 2 are over the $200 review threshold"
└─ DeskPanes
   ├─ list:     QueueList(count, SegmentedControl "Pending · Decided", QueueItem…, Pager)
   ├─ record:   RecordPane (record)(StatusChip, Receipt | Ledger | two Receipts, Chart spark)
   └─ decision: DecisionPane(Checklist, fields, primary + alternative, caption, status with Undo)
```

```
[ Mara Okafor  $214 ]  [        Order #10512        ]   [ Review checklist · 3 of 4 met ]
[ Arrived damaged · 2 d][ Walnut desk shelf    189.00 ]  [ ✓ Within 30 days of delivery ]
[ Ravi Shah    $305 ]  [ Shipping              25.00 ]   [ ! $14 above the $200 threshold ]
[ June Hart     $48 ]  [ Paid                $214.00 ]   [ [Mark denied] [Mark approved] ]
[ Pending · Decided ]  [ "The shelf arrived cracked" ]   [ Runs "Record refund decision" ]
Phone      the list; picking a row opens its record and decision, with a way back
```

| Part           | What goes in it                                                                                                                                                                                                                                                                                                                                                                                                                                   | States                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `PageHeader`   | The title and one sentence from the data (`summarySentence`): the count and the headline. One filter only when the request names one (`data-app-filters`). An internal app may drop the shell's bar and lead with this title (`bar={false}`).                                                                                                                                                                                                     | `null` while loading. A zero is the sentence: "Nothing waits for approval".  |
| `QueueList`    | Rows from `useMetabaseQuery`, most urgent first, each a `QueueItem`: the name and the figure, then a reason and its age ("Arrived damaged · 2 d"), its `marker` the category the reader scans by. No header row, no columns. The first row is picked when the page opens, and the next one after a decision.                                                                                                                                      | "No requests waiting" as good news; "None match these filters" with a reset. |
| `RecordPane`   | The PRIMARY region, marked `(record)`: the item as its domain's document (`components.md`, _A desk_). A `Receipt` for an order, a refund or a bill; a `Ledger` for the slip a request came on; two `Receipt`s with the lines that differ for two sources that should agree; a `StatusChip`, the meta line, a `spark` trend and its reasons for an account. Its query runs for the picked row only. A document reads better than a grid of fields. | `loading` while the picked row's detail loads.                               |
| `DecisionPane` | A `Checklist` of the rules worked out from the record's data, any fields the action takes, the `primary` and its `alternative`, the `caption` naming the action, and the `status` with Undo after a decision. `safer="alternative"` when a check stops the item ("Reject" filled, "Approve anyway" framed).                                                                                                                                       | Pending on the button; the result in words; a failure with what to try.      |

**Variations that keep the signature**, for `BRIEF.md`: many similar rows that mostly get the same decision become a `DataTable` with `RowAction`s, the record opening beside it; a queue of two sources that should agree (orders and invoices) makes the record a comparison; a `KpiRow` of the queue's counts over the panes when the user also watches the flow.

## Signature

A list, the picked item's record as its document, and a decision that runs an action. `npm run check:design` fails a desk whose System marks no `(record)` component or whose page doesn't draw it, or without an action it runs; charts are optional. Also check:

- The first rows are the ones that matter most, and each says why it is in the queue and how long it has waited.
- Every rule in the checklist comes from the request or the data's meaning, worked out from the record, never typed in.
- A decision runs an action and the item leaves the list or changes status; nothing changes only in local state.
