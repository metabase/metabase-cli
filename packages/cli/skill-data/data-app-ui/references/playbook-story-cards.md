# Playbook: Story cards

Full-height cards tapped, swiped or arrowed through one at a time, each one claim with one number or one picture, as in a year in review. The job: land a handful of facts in order, each one remembered on its own.

**Pick it when** the request says "a year in", recap, wrapped, highlights, "cards I tap through", or a story to share on a phone. Not when it will be presented to a room (Deck) or read as an argument (Long read).

## Good practice

- **One claim per card, with its number.** "We booked 286,292 nights", never a topic. The figure under it works best adding a fact rather than repeating the headline's number: per day, its share, its change.
- **One display element per card** (a number, a chart, a clock, a ranking): anything beside it competes.
- **Open on the subject and the period** ("Our 2025 in bookings, May 2025 to April 2026"), and end on what it adds up to.
- **Say where the reader is:** the story's name, which card of how many, and a way back and on, in view on every card.
- **Move like a story.** Taps, swipes and the arrow keys all move through the cards; a sideways swipe moves the cards and an upward one scrolls the page; a drag selects no text.
- **The form is yours.** The cards' look, their rhythm and how each figure is drawn come from this data's story.

## Floor

- A card over 45 words.
- A card whose query comes back empty, shown blank: leave it out.
- A period that isn't a complete window, written out.
- An hour-of-day figure in a time zone it doesn't name, or one that drops the hours with no rows: an empty hour still draws, empty.
- A card that doesn't fit a phone's screen.
- Cards out of view that a keyboard or screen reader still reaches: they carry `aria-hidden` and `inert`.
- A card out of view kept with `invisible`: a Metabase chart in it still draws over the card in view. Unmount it or give it `hidden`.
