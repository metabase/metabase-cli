# Playbook: Board

An internal tool for items moving through stages, shown by where they stand: access requests from pending to granted, renewals from contacted to signed, tickets by status. The user sees where work piles up, opens an item, and moves it on.

**Pick it when** the request names statuses, stages, a pipeline, a board, "by status" or "by day", or the data has a status column of a few values that work moves through. Not when the user decides one item at a time from a sorted queue (Desk).

## Good practice

- **Show where work piles up.** Each stage's count, the stuck items marked, so the user sees the bottleneck before reading a card.
- **Stages in the order work moves,** then the statuses the request didn't name. Every stage shows, an empty one too ("Nothing shipped yet"), and a stage's count is its total even when it shows fewer items.
- **Each item carries its age and its move.** The move is named for the item ("Mark next step: Leeds"), apart from whatever opens it. A card names the item and the one or two facts that place it; the rest opens with the item, so a lane reads at a glance.
- **Show what the next stage needs.** The picked item's record and the checks its move rests on, each worked out from its data.

## Lay it out from the data

Read the items' data before the layout: how many items and stages, and whether they carry dates, owners or targets. That shape picks the layout; a queue on one side and a record on the other is a desk's, not a board's:

- A few stages and a handful of items in each: lanes, in the order work moves.
- Many items, or more stages than fit across: a strip of stage counts over a list of the stage picked.
- Items with a date (due, booked, shipped): a calendar or a week strip, each item on its day in its stage's mark.
- An owner per item: swimlanes by owner, or a roster with each owner's items by stage.
- A target per stage or per owner: each one's progress against it, the furthest behind first.

## Floor

- A move that changes only local state: every move runs an action, unless BRIEF.md's `No actions:` line says why the board has none (`check:design`: `tool-action`).
- A board whose only action sits behind a closed panel.
- A page that scrolls sideways on a phone: a wide board scrolls inside itself (`check:render`: `overflow`).
- A stage left out because it is empty, or an empty stage drawn as a blank column: it says so in words ("Nothing shipped yet").
- Cards that each carry a page of fields, or a picked item's record in one card holding two tables or lists.
