# Playbook: Desk

## The job

An internal app for a queue of things that each need a decision: refunds to approve, expense claims to approve or reject, variances to reconcile, accounts to follow up. The user works it one item at a time: pick the next, read it as the document it is, check it against the rules, decide.

**Pick it when** the request names a queue, a review, approve, reject, triage, reconcile, follow up, or a decision per item. Not when items are checked at a glance and acted on elsewhere (Monitor), or when they move through stages (Board). For example:

- "An app to approve or reject pending expense claims."
- "Review refund requests and decide each one."
- "Reconcile orders against their invoices."

## Information design

The page answers these, in the order its user asks them:

1. **Which one is next?** The list, most urgent first, each row with why it is here.
2. **What is it?** The picked item drawn as its own document: the order as its receipt, the request as the slip it came on, the invoice beside what was ordered.
3. **Does it meet the rules?** A checklist of the rules the decision rests on, each worked out from the item's data.
4. **Decide.** The inputs the decision needs, then one button.

The header sentence carries the count and the headline: "9 requests to assess; the largest is $305 from Ravi Shah".

## One way to build it

A default tree. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
AppShell
├─ PageHeader
└─ DeskPanes
   ├─ QueueList › QueueItem, Pager
   ├─ RecordPane (record) › StatusChip, Receipt | Ledger
   └─ DecisionPane › Checklist
```

## Signature

A list, the picked item's record as its document, and a decision that runs an action. `npm run check:design` fails a desk whose System marks no `(record)` component or whose page doesn't draw it, or without an action it runs; charts are optional. Also check:

- The first rows are the ones that matter most, and each says why it is in the queue and how long it has waited.
- Every rule in the checklist comes from the request or the data's meaning, worked out from the record, never typed in.
- A decision runs an action and the item leaves the list or changes status; nothing changes only in local state.
- The first row is picked when the page opens, and the next one after a decision; the record's query runs for the picked row only.
- When a check stops the item, the safer decision is the primary one (`DecisionPane`'s `safer="alternative"`).
- An empty queue is the header's sentence ("Nothing waits for approval").
