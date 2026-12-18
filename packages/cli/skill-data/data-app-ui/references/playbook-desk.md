# Playbook: Desk

An internal tool for a queue of things that each need a decision: refunds to approve, expense claims to approve or reject, variances to reconcile, accounts to follow up. The user works it one item at a time: pick the next, read it, check it against the rules, decide.

**Pick it when** the request names a queue, a review, approve, reject, triage, reconcile, follow up, or a decision per item. Not when items are checked at a glance and acted on elsewhere (Monitor), or when they move through stages (Board).

## Good practice

- **Put the next action within reach.** The item to work on is open when the page loads, the next one opens after each decision, and the decision is in sight without hunting for it: the user's job is to clear the queue.
- **Order by what matters.** Most urgent first, each item saying why it is here and how long it has waited, so the user trusts the order.
- **Show the item as what it is.** An order as its lines and their total, a request as the slip it came on, an invoice beside what was ordered: the user checks the thing itself, not a grid of its fields.
- **Show the rules the decision rests on,** each worked out from the item's data ("$14 above the review threshold"), so every decision can be checked. When a rule stops the item, the safer decision is the prominent one.
- **Lay the record out by subject.** The record opens on its header: the item's name as the largest text in the record, with where it is, its code, its status and its age under it. Beneath, each subject that holds more than a name (the request, the customer's history, their orders) is a small card with its own title, so the eye finds each without reading the whole pane. Each shows the data behind the item's status, not only its label: for a flag like "Orders down a third on last week", the store's recent weekly orders and its past flags. A subject's facts are a `Facts`, each value beside its label.
- **Act on many from the table.** A table's bulk actions sit in its head, beside the count picked ("3 picked", Retire, Extend: `DataTable`'s `picking`), never in a card of their own under it.
- **Say what happened.** After a decision, the outcome in words, the item leaves the queue or changes status, and Undo where the action allows it.

## Lay it out from the data

Read the queue's data before the layout: what each item is, what it is decided from, what it is checked against, how many there are. That shape picks the layout, and the record's query runs for the item in view only:

- Items decided from what their row says: a table that decides inline.
- Items each decided from a record read in full, beside the others still waiting: the queue in a column beside the record.
- A few items that each take reading: one at a time at full width, with next, back and how many are left.
- Two sources that should match (what was ordered and what arrived, what was billed and what was paid): the two side by side per item, the difference marked, the decision beside it.
- Items due on a day or in a slot: a schedule by day, the overdue first.
- People (joiners, leavers, a team to check): a roster, a row or a small card per person with what is outstanding for them.
- A checklist per person or place: one checklist each with its progress, the least finished first.
- Items that move through stages: a board (Board). A decision that takes an entry: its form leads (Form tool).

## Floor

- A rule or threshold typed in rather than taken from the request or the data's meaning.
- Decisions painted in a state's colours: Approve is not green and Reject is not red.
- A queue past a page with no pager, or a table the app draws with no button on its rows.
- A record pane that is one card of everything, cut by rules, or a card holding two tables or lists.
- A card that holds only a name or one line, such as the store's name alone: it belongs in the record's header.
- A label and its value, or a name and its figure, at a wide card's two edges (`check:render`: `spread-row`).
- A first screen that waits for a pick, a picker and its help text with no item open (`check:render`: `empty-start`).
- An empty queue drawn as an empty table: it is good news, said in words ("Nothing waits for approval").
