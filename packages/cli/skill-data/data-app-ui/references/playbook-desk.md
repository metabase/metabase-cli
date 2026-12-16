# Playbook: Desk

An internal tool for a queue of things that each need a decision: refunds to approve, expense claims to approve or reject, variances to reconcile, accounts to follow up. The user works it one item at a time: pick the next, read it, check it against the rules, decide.

**Pick it when** the request names a queue, a review, approve, reject, triage, reconcile, follow up, or a decision per item. Not when items are checked at a glance and acted on elsewhere (Monitor), or when they move through stages (Board).

## Good practice

- **Put the next action within reach.** The item to work on is open when the page loads, the next one opens after each decision, and the decision is in sight without hunting for it: the user's job is to clear the queue.
- **Order by what matters.** Most urgent first, each item saying why it is here and how long it has waited, so the user trusts the order.
- **Show the item as what it is.** An order as its lines and their total, a request as the slip it came on, an invoice beside what was ordered: the user checks the thing itself, not a grid of its fields.
- **Show the rules the decision rests on,** each worked out from the item's data ("$14 above the review threshold"), so every decision can be checked. When a rule stops the item, the safer decision is the prominent one.
- **Lay the record out by subject.** The record opens on its header: the item's name as the largest text in the record, with where it is, its code, its status and its age under it. Beneath, each subject that holds more than a name (the request, the customer's history, their orders) is a small card with its own title, so the eye finds each without reading the whole pane.
- **Say what happened.** After a decision, the outcome in words, the item leaves the queue or changes status, and Undo where the action allows it.
- **The queue-beside-the-record split is a habit to question, not the desk.** It earns its place when each item's record must be read beside the queue. Items decided at a glance of their row are a table that decides inline, a few items that each take reading are one at a time at full width with next and back, items that move through stages are a board (Board), and a decision that takes an entry leads with its form (Form tool). Pick the layout from this queue's job and its data; the record's query runs for the item in view only.

## Floor

- A decision that changes only local state: every decision runs an action, and the app runs one, unless BRIEF.md's `No actions:` line says why it has none (`check:design`: `tool-action`).
- A rule or threshold typed in rather than taken from the request or the data's meaning.
- Decisions painted in a state's colours: Approve is not green and Reject is not red.
- A queue past a page with no pager, or a table the app draws with no button on its rows.
- A record pane that is one card of everything, cut by rules, or a card holding two tables or lists.
- A card that holds only a name or one line, such as the store's name alone: it belongs in the record's header.
- A first screen that waits for a pick, a picker and its help text with no item open (`check:render`: `empty-start`).
- An empty queue drawn as an empty table: it is good news, said in words ("Nothing waits for approval").
