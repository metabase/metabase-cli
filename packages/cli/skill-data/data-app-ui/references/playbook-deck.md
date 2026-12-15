# Playbook: Deck

Slides presented to a room from live data: a board deck, a quarterly review, a monthly business review. One claim per slide, shown rather than written: a chart on most slides, the presenter's words in the notes.

**Pick it when** the request says deck, slides, present, a board or team meeting, or speaker notes. Not when people read it alone at their own pace (Long read) or tap through it on a phone (Story cards).

## Good practice

- **One claim per slide, shown by its figure.** A headline claim with its number and a Metabase chart that shows it; the talk carries the rest. A slide of only words usually reads better as notes.
- **The presenter's words in speaker notes,** from the same queries: the why, the comparison, the caveat. They show at the start, and a toggle with `aria-pressed` shows and hides them.
- **Open on the deck's subject and period.**
- **Say where the presenter is:** the deck's name and which slide of how many, the arrow keys moving the deck.
- **Read from the back of the room.** Charts large, legends whole, labels uncut.
- **The form is yours.** The slides' look and the order of the argument come from this data.

## Floor

- A slide over 45 words (`check:design`), the notes not counted.
- A number without its period and source in the figure's caption.
- A slide whose query comes back empty, shown blank: drop it.
- A slide that keeps a fixed ratio on a phone and cuts its content: it grows with its content.
