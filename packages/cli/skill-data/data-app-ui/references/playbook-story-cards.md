# Playbook: Story cards

## The job

Full-height cards tapped, swiped or arrowed through one at a time, each one claim with one number or one picture, as in a year in review.

**Pick it when** the request says "a year in", recap, wrapped, highlights, "cards I tap through", or a story to share on a phone. Not when it will be presented to a room (Deck) or read as an argument (Long read).

**The job:** land 5 to 8 facts in order, each one remembered on its own. The playbook fixes the job, the regions and the floor; how each card is composed is yours.

## Information design

| Region         | Job                                                                                                                                                        | States                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Card (PRIMARY) | A headline claim with its number, one element at display size (a number, a chart, a clock or a ranking), a sentence of context, its period and its source. | A card whose query comes back empty is left out, never shown blank. |
| Deck bar       | The story's name, "Card 2 of 6", and previous and next buttons.                                                                                            | Always visible.                                                     |
| Progress       | A tick per card along each card's top, the ones read filled.                                                                                               | Counts only the cards shown.                                        |
| Opening card   | The subject and the period: "Our 2025 in bookings, May 2025 to April 2026".                                                                                | A skeleton figure until its first query answers.                    |

## Reference layout

Sketch two or three for this request in `BRIEF.md`, adapting these, then pick the one that fits the job best and run the mirror test on it. For example:

- **One claim per card.** An opening total, then when, what, where and who, and a closing card that adds it up, each card on the next story ground. Wins for a recap people tap through.
- **Number, then picture.** Pairs of cards: one with the big number, the next with the chart or the clock that explains it. Wins when 3 or 4 strong facts each have a shape (hours, months, hotels).
- **The best of.** A card per winner (the top room type, the busiest hotel, the best month), its number on top and a short ranking of the runners-up under it. Wins when the story is about leaders.

**Build it from** _Story parts_ in `layout-blocks.md` (the deck bar, a figure on each card, numbers in sentences, the story grounds), `QueryPanel` inside a figure, and this anatomy:

- **Stage.** Under the deck bar, `height: max(520px, calc(100vh - 64px))`, `overflow: hidden`, `container-type: size`, `touch-action: pan-y`, `user-select: none`.
- **Track.** Every card stays mounted, in a flex row 24px apart, centred on the stage. A card is `min(100cqh - 48px, (100cqw - 48px) * 16 / 9, 820px)` tall and 9/16 of that wide; the track moves by `translateX(calc(-1 * (index * (width + 24px) + width / 2)))` so the current one sits centred, its neighbours peeking at `scale(0.9)` and 70% opacity, `aria-hidden` and `inert`. The current card takes `box-shadow: 0 20px 44px -22px` in the ink at 55%.
- **Card.** `padding: 24px 28px 32px`, a 28px radius, a column 20px apart, `container-type: inline-size`, filled with its ground. Along its top a tick per card, 4px tall, 6px apart, 2px radius, the ink at 28%, the ones read in full ink. The headline in the display face at `clamp(24px, 9cqi, 40px)`/800, `line-height: 1.05`, `-0.02em`, balanced; the figure fills the middle (`flex: 1`, centred), its label at `clamp(18px, 6cqi, 26px)`/700; a sentence under it at 17px/1.45 in `--ink-muted`.
- **Pointer.** On the stage's pointer-up, unless it started on a button or a link: a swipe of 40px or more goes the way the card is pulled, and a tap goes back on the left third and on anywhere else.
- **An hour clock**, what Metabase can't draw: 24 bars round a circle, midnight at the top, each from radius 34 out toward 92 by its share of the busiest hour, `stroke-width: 5` with round caps, over a track at 14%; bars at 55% and the busiest at 100%, in the ink; 0, 6, 12 and 18 at radius 108 in 11px `--ink-muted`; the busiest hour named in the middle at 26px/800. An hour with no row draws an empty bar.

Name in the System each part you build (a progress mark, the plate a figure sits on): the stories that read best draw their own, from one object of their subject.

## Aesthetic direction

Bold and full-bleed: each card fills its ground, the story grounds from the look's accent, second hue and ink taking turns so no two neighbouring cards share one. One display element per card at display size, the headline over it in the story face, the source small at the foot.

## Signature

One claim per card, each with its number and one display element. `npm run check:design` holds a story to no chart floor, and flags a card over 45 words. Also check:

- Each headline is a claim with its number ("We booked 286,292 nights"), and the figure under it adds a fact rather than repeating that number: per day, its share, its change.
- One display element per card; nothing competes with it.
- Every period is a complete window, written out.
- An hour-of-day figure uses the hotels' local time, or says which time zone it shows.
- Taps, swipes and the arrow keys all move through the cards, and each card fits a 390px screen.
