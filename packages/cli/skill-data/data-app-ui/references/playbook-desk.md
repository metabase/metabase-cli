# Playbook: Desk

## The job

An internal app for a queue of things that each need a decision: refunds to approve, reorder requests to approve or reject, variances to reconcile, stores to follow up. The user works it one item at a time: pick the next, read it as the document it is, check it against the rules, decide.

**Pick it when** the request names a queue, a review, approve, reject, triage, reconcile, follow up, or a decision per item. Not when items are checked at a glance and acted on elsewhere (Monitor), or when they move through stages (Board). For example:

- "An app to approve or reject pending reorder requests."
- "Review refund requests and decide each one."
- "Reconcile orders against their invoices."

## Information design

The page answers these, left to right:

1. **Which one is next?** The list, most urgent first, each row with why it is here.
2. **What is it?** The picked item drawn as its own document: the order as its receipt, the request as the slip it came on, the invoice beside what was ordered.
3. **Does it meet the rules?** A checklist of the rules the decision rests on, each worked out from the item's data.
4. **Decide.** The inputs the decision needs, then one button.

The header sentence carries the count and the headline: "9 requests to assess; the largest is $305 from Ravi Shah". How big the queue is and whether it grows are a line in that sentence, or a small chart inside a stat, never the page's lead.

## Reference layout

```
Header     title · "9 requests wait; 2 are over the $200 review threshold"
List 4fr               Record 5fr                        Decision 4fr
[ Mara Okafor  $214 ]  [        Order #10512        ]   [ Review checklist · 3 of 4 met ]
[ Arrived damaged · 2 d][ Walnut desk shelf    189.00 ]  [ ✓ Within 30 days of delivery ]
[ Ravi Shah    $305 ]  [ Shipping              25.00 ]   [ ! $14 above the $200 threshold ]
[ June Hart     $48 ]  [ Paid                $214.00 ]   [ [Mark denied] [Mark approved] ]
[ Pending · Decided ]  [ "The shelf arrived cracked" ]   [ Runs "Record refund decision" ]
Phone      the list; choosing a row opens its record and decision, with a way back
```

| Region   | Build it from                                                                                                                                                                                                                                                                                   | States                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Header   | `PageHeader` with `summarySentence`: the count and the headline. One filter only when the request names one (`data-app-filters`).                                                                                                                                                               | Left out while loading. A zero is the sentence: "Nothing waits for approval". |
| Panes    | `ListDetail` holding the three panes below; the first row is picked when the page opens (`layout-blocks.md`, _List and detail_).                                                                                                                                                                | On a phone, the list alone until a row is chosen.                             |
| List     | A `ListPane` of `ListRow`s from `useMetabaseQuery` rows, most urgent first: the name, a reason and its age ("Arrived damaged · 2 d"), the amount as `value`. No table chrome: no header row, no columns. A `Segmented` "Pending / Decided" in its `meta` keeps the decided ones one click away. | "No requests waiting" as good news; "None match these filters" with a reset.  |
| Record   | The PRIMARY region: a `RecordPane` whose body is the item as its domain's document, a `Receipt`, a `Comparison` with the difference marked, or a profile with a small trend (`layout-blocks.md`, _The record as a document_). Never a grid of fields.                                           | A skeleton at the document's height while the picked row's detail loads.      |
| Decision | An `ActionPanel`: a `Checklist` of the rules worked out from the record's data, any `Field`s the action takes, then one `primary` `Button` and its quiet alternative, the `caption` naming the action and what it saves, and `status` with the last decision and its Undo.                      | Pending on the button; the result in words; a failure with what to try.       |

**Variations that keep the signature**, for `BRIEF.md`: many similar rows that mostly get the same decision become an `ActionTable` with `actions` and `bulkActions`, the record in a `Drawer`, the earlier layout of this playbook; a queue of two sources that should agree (orders and invoices) makes the record a `Comparison`; a stat strip of the queue with a small chart inside one `Stat` (`chart`) over the panes when the user also watches the flow.

**Start from:** `ListDetail`; `ListPane` and `ListRow` with `Avatar`, `Swatch` or `Pill`; `RecordPane` with `Receipt`, `Comparison` or a `Sparkline`; `ActionPanel` with `Checklist`, `Field`, `Button`; `Segmented`; `PageHeader` with `summarySentence`; `useAction` (`data-app-actions`); `QueryPanel` around each query.

## Aesthetic direction

An internal tool, quiet and exact: the neutral look (`visual-design.md`, section 2) on a white page, the list a column of rows with the picked one on the tint, the record set like the paper it stands for (monospace figures between dashed rules for a receipt), the decision pane with its one near-black primary button at the foot. Color only on state: a rule not met, an amount over its threshold, the difference in a comparison, and the one highlight the look keeps.

## Signature

A list, the picked item's record as its document, and a decision that runs an action. `npm run check:design` fails a desk without a record (`RecordPane`, `Receipt` or `Comparison`) or without an action it runs; charts are optional. Also check:

- The first rows are the ones that matter most, and each says why it is in the queue and how long it has waited.
- Every rule in the checklist comes from the request or the data's meaning, worked out from the record, never typed in.
- A decision runs an action and the item leaves the list or changes status; nothing changes only in local state.
- After a decision, the status line (`role="status"`) says what was decided, in words ("Approved 40 kg of tapioca pearls for Downtown"), with an Undo that runs the action back; the next item is picked, and the decided ones stay one click away.
- The list shows 10 rows a page with its count; rows that share a name say what tells them apart.
- At 390px the list comes first, a row opens its record and decision full width, and nothing overflows the page.
