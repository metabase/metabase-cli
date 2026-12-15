# Playbook: Deck

## The job

Slides presented to a room from live data: a board deck, a quarterly review, a monthly business review. One claim per slide, shown, not written: a chart on most slides, the presenter's words in the notes.

**Pick it when** the request says deck, slides, present, a board or team meeting, or speaker notes. Not when people read it alone at their own pace (Long read) or tap through it on a phone (Story cards).

## Information design

| Region          | Job                                                                                                                                       | States                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Slide (PRIMARY) | A headline claim with its number, one figure that shows it (a Metabase chart on most slides), and little else: the talk carries the rest. | A placeholder in the figure while it loads; a slide with no data is dropped. |
| Speaker notes   | What the presenter says over the slide, from the same queries: the why, the comparison, the caveat.                                       | Shown or hidden from the deck bar.                                           |
| Deck bar        | The deck's name, "Slide 3 of 12", the notes toggle and the arrows.                                                                        | In view on every slide.                                                      |
| Title slide     | The deck's subject and period.                                                                                                            | Waits for the period's query.                                                |

## What makes it work

Taste that has served this job, yours to replace with your own.

Built for the back of a room: a headline large enough to read from there, one chart filling the rest with few series and direct labels, and no text smaller than body text. Title and section slides on a story ground from the accent or the second hue mark where the talk turns. Sequences that work:

- **Claim and chart.** Every slide between the title and the close: the headline across the top, one chart filling the rest, its caption under it. Suits a review that walks through trends.
- **Number, then why.** A big-number slide, then a chart slide that explains it, in pairs. Suits a short deck of 3 or 4 headline results.
- **Section openers.** A title slide on a story ground for each area (sales, regions, products), then two or three chart slides under it. Suits a long deck that covers several areas.

## One way to build it

A default layout. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

As components: `the deck's own Deck(deck bar, Slide(headline, Figure(chart: StaticQuestion), one line with Num accent)…, speaker notes)`, with components.md's _Stories of cards and slides_ for the deck bar and its keys, the story grounds and the word count.

If you use the template's parts: `Figure` with a `StaticQuestion` as its `chart`, `Num accent` for a number in a sentence, and a part of your own (`Deck`, `Slide`) built from the primitives in `src/components/ui` and the theme's scales. The slide is the deck's own.

- **Stage.** The page is the paper with a touch of the ink. Under the deck bar, one slide centred and large, at 16:9, and only the current slide mounted.
- **Slide.** 16:9, on the paper or its ground, rounded, lifted on a soft shadow in the ink, its parts in one column. The headline in the story face at `text-headline`, bold, on one or two lines; the `Figure` fills the middle; one line under it at `text-lead` in `--ink-muted`. A footer with the deck's name and the slide's number at either end, tabular, a hairline above. On a phone the slide drops its ratio and grows with its content.
- **Speaker notes.** Under the slide at its width, on the paper in a hairline frame, at `text-read`, under a "Speaker notes" `text-kicker` label in the muted ink, shown at the start. A "Speaker notes" `Button` in the deck bar, filled while on, shows and hides them; it carries `aria-pressed`.

## Signature

One claim per slide, shown by a chart. `npm run check:design` holds a story to no chart floor, and flags a slide over 45 words. Also check:

- Most slides show their claim in a chart; a slide of only words usually reads better as notes.
- Every number has its period and its source in the figure's caption.
- The arrow keys move the deck, and the counter says where the presenter is.
- Charts read from the back of the room, their legends whole and their labels uncut.
