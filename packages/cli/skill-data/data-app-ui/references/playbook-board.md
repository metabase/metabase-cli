# Playbook: Board

An internal tool for items moving through stages, shown by where they stand: access requests from pending to granted, renewals from contacted to signed, tickets by status. The user sees where work piles up, opens an item, and moves it on.

**Pick it when** the request names statuses, stages, a pipeline, a board, "by status" or "by day", or the data has a status column of a few values that work moves through. Not when the user decides one item at a time from a sorted queue (Desk).

## Good practice

- **Show where work piles up.** Each stage's count, the stuck items marked, so the user sees the bottleneck before reading a card.
- **Stages in the order work moves,** then the statuses the request didn't name. Every stage shows, an empty one too ("Nothing shipped yet"), and a stage's count is its total even when it shows fewer items.
- **Each item carries its age and its move.** The move is named for the item ("Mark next step: Leeds"), apart from whatever opens it. A card names the item and the one or two facts that place it; the rest opens with the item, so a lane reads at a glance.
- **Show what the next stage needs.** The picked item's record and the checks its move rests on, each worked out from its data.
- **The form is yours.** Lanes, a stage strip over a list, a calendar by day, swimlanes by owner: whatever shows this flow best. A queue on one side and a record on the other is a desk's habit, not a board.

## Floor

- A move that changes only local state: every move runs an action, unless BRIEF.md's `No actions:` line says why the board has none (`check:design`: `tool-action`).
- A board whose only action sits behind a closed panel.
- A page that scrolls sideways on a phone: a wide board scrolls inside itself (`check:render`: `overflow`).
- A stage left out because it is empty, or an empty stage drawn as a blank column: it says so in words ("Nothing shipped yet").
- Cards that each carry a page of fields, or a picked item's record in one card holding two tables or lists.
