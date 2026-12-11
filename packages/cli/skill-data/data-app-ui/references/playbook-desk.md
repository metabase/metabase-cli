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

| Region   | Anatomy                                                                                                                                                                                                                                               | States                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Header   | The title and one sentence from the data (`summarySentence`): the count and the headline. One filter only when the request names one (`data-app-filters`).                                                                                            | Left out while loading. A zero is the sentence: "Nothing waits for approval". |
| Panes    | List and detail (`layout-blocks.md`): the list, the record and the decision side by side; the first row is picked when the page opens.                                                                                                                | On a phone, the list alone until a row is chosen.                             |
| List     | Rows from `useMetabaseQuery`, most urgent first, two lines each: the name and the amount, then a reason and its age ("Arrived damaged · 2 d"). No header row, no columns. Tabs "Pending · Decided" over it, each with its count.                      | "No requests waiting" as good news; "None match these filters" with a reset.  |
| Record   | The PRIMARY region: the item as its domain's document, a receipt, the slip it came on, a comparison with the difference marked, or a profile with a small trend (`layout-blocks.md`, _The record as a document_). Never a grid of fields.             | A skeleton at the document's height while the picked row's detail loads.      |
| Decision | The decision pane (`layout-blocks.md`): a checklist of the rules worked out from the record's data, any fields the action takes, one filled primary and its framed neutral alternative, the caption naming the action, and the status line with Undo. | Pending on the button; the result in words; a failure with what to try.       |

**Variations that keep the signature**, for `BRIEF.md`: many similar rows that mostly get the same decision become a table of rows to act on (`layout-blocks.md`), the record opening beside it or over it; a queue of two sources that should agree (orders and invoices) makes the record a comparison; a strip of the queue's counts with a small chart inside one tile over the panes when the user also watches the flow.

**Components to name in the System:** the list card with its count, its Pending · Decided control and its chevron pager, the list row with its category marker (default, hover, picked, decided), the record as its document, marked `(record)`, the checklist line (pass, warn, stop, pending), the decision pane with its two buttons (primary, neutral; pending, done, failed), and the status line. Each from the tokens; `QueryPanel` around each query; `useAction` (`data-app-actions`) behind the buttons.

## Aesthetic direction

An internal tool, quiet and exact: the neutral look (`visual-design.md`, section 2) on a white page, columns split by hairlines rather than shadows, the list a card of two-line rows, each with a marker in the category's chart color, the picked one on the tint inset from the card's edges, the record set like the paper it stands for (monospace figures between dashed rules for a receipt, the title in the display face), the decision pane a card on the page's surface like the other panes, its one filled primary button in the look's second hue at the foot. Color only on state: a rule not met, an amount over its threshold, the difference in a comparison, and the one highlight the look keeps. The desks that read best carry one domain object all the way through: the slip, the receipt, the ledger.

## Signature

A list, the picked item's record as its document, and a decision that runs an action. `npm run check:design` fails a desk whose System marks no `(record)` component or whose page doesn't draw it, or without an action it runs; charts are optional. Also check:

- The first rows are the ones that matter most, and each says why it is in the queue and how long it has waited.
- Every rule in the checklist comes from the request or the data's meaning, worked out from the record, never typed in.
- The decision buttons read as buttons at a glance, framed or filled, and neither is green or red: Approve and Reject in colored text is the category's failure.
- A table of rows holds three to five columns, the row's identity in one cell; no date or figure wraps onto a second line.
- A decision runs an action and the item leaves the list or changes status; nothing changes only in local state.
- After a decision, the status line (`role="status"`) says what was decided, in words ("Approved $412.50 of travel for the Lisbon office"), with an Undo that runs the action back; the next item is picked, and the decided ones stay one click away.
- The list shows 10 rows a page with its count; rows that share a name say what tells them apart.
- At 390px the list comes first, a row opens its record and decision full width, and nothing overflows the page.
