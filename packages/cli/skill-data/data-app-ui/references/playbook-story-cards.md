# Playbook: Story cards

## The job

Full-height cards tapped, swiped or arrowed through one at a time, each one claim with one number or one picture, as in a year in review.

**Pick it when** the request says "a year in", recap, wrapped, highlights, "cards I tap through", or a story to share on a phone. Not when it will be presented to a room (Deck) or read as an argument (Long read).

**The job:** land 5 to 8 facts in order, each one remembered on its own. The playbook fixes the job, the regions and the floor; how each card is composed is yours.

## Information design

| Region         | Job                                                                                                                                                                 | States                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Card (PRIMARY) | A headline claim with its number in `Num`, one element at display size (a number, a chart, a clock or a ranking), a sentence of context, its period and its source. | A card whose query comes back empty is left out, never shown blank. |
| Deck bar       | The story's name, "Card 2 of 6", and previous and next buttons.                                                                                                     | Always visible.                                                     |
| Progress       | A tick per card along each card's top, the ones read filled.                                                                                                        | Counts only the cards shown.                                        |
| Opening card   | The subject and the period: "Our 2025 in bookings, May 2025 to April 2026".                                                                                         | A skeleton figure until its first query answers.                    |

## Reference layout

Sketch two or three for this request in `BRIEF.md`, adapting these, then pick the one that fits the job best and run the mirror test on it. For example:

- **One claim per card.** An opening total, then when, what, where and who, and a closing card that adds it up, each card on the next story ground. Wins for a recap people tap through.
- **Number, then picture.** Pairs of cards: one with the big number, the next with the chart or the clock that explains it. Wins when 3 or 4 strong facts each have a shape (hours, months, hotels).
- **The best of.** A card per winner (the top room type, the busiest hotel, the best month), its number on top and a short ranking of the runners-up under it. Wins when the story is about leaders.

**Start from:** `StoryCards` of `Card` (`headline`, `figure`, `ground`); `Figure` with `value` for a number, or with a `StoryChart`, `HourClock` or `Ranking` inside; `Num` for a number in a sentence; `QueryPanel` inside a figure; `formatWindow(completeWindow(…))` for each period. The palette is the story grounds `src/tokens.ts` derives from the look. A story has no top bar. Name in the System the story parts you use and each component of your own (a progress mark, the plate a figure sits on): the stories that read best draw their own, from one object of their subject.

## Aesthetic direction

Bold and full-bleed: each card fills its ground, the story grounds from the look's accent, second hue and ink taking turns so no two neighbouring cards share one. One display element per card at display size, the headline over it in the story face, the source small at the foot.

## Signature

One claim per card, each with its number and one display element. `npm run check:design` holds a story to no chart floor, and flags a card over 45 words. Also check:

- Each headline is a claim with its number ("We booked 286,292 nights"), and the figure under it adds a fact rather than repeating that number: per day, its share, its change.
- One display element per card; nothing competes with it.
- Every period is a complete window, written out.
- An hour-of-day figure uses the hotels' local time, or says which time zone it shows.
- Taps, swipes and the arrow keys all move through the cards, and each card fits a 390px screen.
