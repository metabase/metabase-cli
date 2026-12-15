# Playbook: Story cards

## The job

Full-height cards tapped, swiped or arrowed through one at a time, each one claim with one number or one picture, as in a year in review. The job: land 5 to 8 facts in order, each one remembered on its own.

**Pick it when** the request says "a year in", recap, wrapped, highlights, "cards I tap through", or a story to share on a phone. Not when it will be presented to a room (Deck) or read as an argument (Long read).

## Information design

| Region         | Job                                                                                                                                                        | States                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Card (PRIMARY) | A headline claim with its number, one element at display size (a number, a chart, a clock or a ranking), a sentence of context, its period and its source. | A card whose query comes back empty is left out, never shown blank. |
| Deck bar       | The story's name, "Card 2 of 6", and previous and next buttons.                                                                                            | In view on every card.                                              |
| Progress       | A tick per card, the ones read marked.                                                                                                                     | Counts only the cards shown.                                        |
| Opening card   | The subject and the period: "Our 2025 in bookings, May 2025 to April 2026".                                                                                | A placeholder figure until its first query answers.                 |

## What makes it work

Taste that has served this job, yours to replace with your own.

Bold and full-bleed: each card fills its ground, the story grounds from the look's brand, its chart colors and ink taking turns so no two neighbouring cards share one and each move reads as a new fact. One display element per card at display size, the headline over it in the story face, the source small at the foot. Sequences that work:

- **One claim per card.** An opening total, then when, what, where and who, and a closing card that adds it up, each card on the next story ground. Suits a recap people tap through.
- **Number, then picture.** Pairs of cards: one with the big number, the next with the chart or the clock that explains it. Suits 3 or 4 strong facts that each have a shape (hours, months, hotels).
- **The best of.** A card per winner (the top room type, the busiest hotel, the best month), its number on top and a short ranking of the runners-up under it. Suits a story about leaders.

## One way to build it

A default layout. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

As components: `the story's own Story(deck bar, track of Card(progress ticks, headline, Figure in QueryPanel, one sentence with Num accent)…)`, with components.md's _Stories of cards and slides_ for the deck bar and its keys, the story grounds and the word count.

If you use the template's parts: `Figure`, `Num accent`, and a part of your own (`Story`, `Card`) built from the primitives in `src/components/ui` and the theme's scales. The card is the story's own.

- **Stage.** Under the deck bar, the rest of the screen's height, tall enough that a card keeps its figure; nothing spills out of it. A sideways swipe moves the cards while an upward one scrolls the page, and a drag selects no text.
- **Track.** Every card mounted, side by side on one track with a small gap. A card is 9:16, as tall as the stage holds with a margin, and stops growing on a large screen. The track slides so the current card sits centred, its neighbours peeking at either side, smaller and faded, and those neighbours carry `aria-hidden` and `inert`. The current card is lifted on a soft shadow in the ink.
- **Card.** Filled with its ground, generously rounded, its parts in one column. Along its top a thin tick per card, the ones read in full ink, the rest faint. The headline in the display face at `text-headline`, extra bold, tight and balanced; the `Figure` fills the middle, its label bold; a sentence under it at `text-lead` in `--ink-muted`.
- **Pointer.** On the stage's pointer-up, unless it started on a button or a link: a swipe past a short drag goes the way the card is pulled, and a tap goes back on the left third and on anywhere else.
- **An hour clock**, what Metabase can't draw: 24 bars round a circle, midnight at the top, each from an inner ring outward by its share of the busiest hour, with round caps over a faint track; the bars in the ink, lighter, and the busiest at full strength; 0, 6, 12 and 18 just outside the ring in `--ink-muted`; the busiest hour named in the middle, large and extra bold. An hour with no row still draws its bar, empty, so the clock keeps all 24.

## Signature

One claim per card, each with its number and one display element. `npm run check:design` holds a story to no chart floor, and flags a card over 45 words. Also check:

- Each headline is a claim with its number ("We booked 286,292 nights"), and the figure under it works best adding a fact rather than repeating that number: per day, its share, its change.
- One display element per card reads strongest; anything beside it competes.
- Every period is a complete window, written out.
- An hour-of-day figure uses the hotels' local time, or says which time zone it shows.
- Taps, swipes and the arrow keys all move through the cards, and each card fits a phone's screen.
