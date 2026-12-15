# Playbook: Story cards

## The job

Full-height cards tapped, swiped or arrowed through one at a time, each one claim with one number or one picture, as in a year in review. The job: land 5 to 8 facts in order, each one remembered on its own.

**Pick it when** the request says "a year in", recap, wrapped, highlights, "cards I tap through", or a story to share on a phone. Not when it will be presented to a room (Deck) or read as an argument (Long read).

## Information design

| Region         | Job                                                                                                                                                                  | States                                                              |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Card (PRIMARY) | A headline claim with its number, one display element (a number in `text-display`, a chart, a clock or a ranking), a sentence of context, its period and its source. | A card whose query comes back empty is left out, never shown blank. |
| Deck bar       | The story's name, "Card 2 of 6", and previous and next buttons.                                                                                                      | In view on every card.                                              |
| Progress       | A tick per card, the ones read marked.                                                                                                                               | Counts only the cards shown.                                        |
| Opening card   | The subject and the period: "Our 2025 in bookings, May 2025 to April 2026".                                                                                          | A placeholder figure until its first query answers.                 |

## One way to build it

A default tree. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
Story                                 the app's own, with components.md's Stories of cards and slides
├─ deck bar
└─ track › Card › Figure, Num
```

## Signature

One claim per card, each with its number and one display element. `npm run check:design` holds a story to no chart floor, and flags a card over 45 words. Also check:

- Each headline is a claim with its number ("We booked 286,292 nights"), and the figure under it works best adding a fact rather than repeating that number: per day, its share, its change.
- One display element per card reads strongest; anything beside it competes.
- Every period is a complete window, written out.
- An hour-of-day figure uses the hotels' local time, or says which time zone it shows.
- Taps, swipes and the arrow keys all move through the cards, and each card fits a phone's screen.
- Every card stays mounted on one track; the cards out of view carry `aria-hidden` and `inert`.
- A sideways swipe moves the cards and an upward one scrolls the page; a drag selects no text. On the stage's pointer-up, unless it started on a button or a link, a swipe past a short drag goes the way the card is pulled, and a tap goes back on the left third and on anywhere else.
- A figure Metabase can't draw, such as an hour clock, keeps every bucket: an hour with no row still draws its bar, empty.
