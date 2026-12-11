// A story's parts, for what people read from start to end or present: never an app's. A story has
// no top bar, KPI row or grid of panels: those turn it into a dashboard.
// - Story cards: `StoryCards` of `Card`, full-screen cards tapped, swiped or arrowed through.
// - Deck: `Slides` of `Slide`, 16:9 slides with a counter and speaker notes.
// - Long read: `LongRead` of `Chapter`, a reading column with a contents rail.
// Each card or slide has one element at display size: its `figure`. Every number is a `Figure`,
// whose label, period, note and source are required: its value comes from a `useMetabaseQuery`
// row over a `completeWindow`, and `formatWindow` writes its period. A chart is a Metabase question
// in a `StoryChart` inside a `Figure`; `HourClock` and `Ranking` draw what Metabase can't.
// Colors come from the story tokens src/tokens.ts derives from the look.
import {
  Children,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  CSSProperties,
  KeyboardEvent,
  PointerEvent,
  ReactElement,
  ReactNode,
  RefObject,
} from "react";

import { HOURS_PER_DAY, formatHour } from "./format";
import styles from "./story.module.css";
import { tokens } from "./tokens";
import { ChartFrame } from "./ui";

const SWIPE_MIN_PX = 40;
// A tap on the first third of a card goes back, anywhere else goes on.
const TAP_BACK_SHARE = 1 / 3;
const WORDS_PER_MINUTE = 230;
// A section counts as the one being read once its top passes this share of the viewport.
const READING_LINE_SHARE = 0.3;
const DEFAULT_RANKING_LIMIT = 5;
const DEGREES_PER_HOUR = 360 / HOURS_PER_DAY;
const CLOCK_INNER_RADIUS = 34;
const CLOCK_OUTER_RADIUS = 92;
const CLOCK_LABEL_RADIUS = 108;
const CLOCK_LABEL_HOURS = [0, 6, 12, 18];
const SECTION_SELECTOR = "[data-story-section]";
const INTERACTIVE_SELECTOR = "a, button, input, select, textarea, [role='button']";

export type DeckAction = "next" | "previous" | "first" | "last";

// The card or slide an action lands on, never past either end.
export function stepDeck(index: number, action: DeckAction, count: number): number {
  const last = Math.max(count - 1, 0);
  switch (action) {
    case "next": {
      return Math.min(index + 1, last);
    }
    case "previous": {
      return Math.max(index - 1, 0);
    }
    case "first": {
      return 0;
    }
    case "last": {
      return last;
    }
  }
}

const KEY_ACTIONS = new Map<string, DeckAction>([
  ["ArrowRight", "next"],
  ["ArrowDown", "next"],
  ["PageDown", "next"],
  [" ", "next"],
  ["ArrowLeft", "previous"],
  ["ArrowUp", "previous"],
  ["PageUp", "previous"],
  ["Home", "first"],
  ["End", "last"],
]);

export function keyAction(key: string): DeckAction | null {
  return KEY_ACTIONS.get(key) ?? null;
}

// A swipe goes the way the finger pulls the card; a tap goes back on the first third.
export function pointerAction(
  startX: number,
  endX: number,
  left: number,
  width: number,
): DeckAction {
  const distance = endX - startX;
  if (Math.abs(distance) >= SWIPE_MIN_PX) {
    return distance < 0 ? "next" : "previous";
  }
  return endX - left < width * TAP_BACK_SHARE ? "previous" : "next";
}

interface Deck {
  current: number;
  go: (action: DeckAction) => void;
}

function useDeck(count: number): Deck {
  const [index, setIndex] = useState(0);
  const go = (action: DeckAction) => setIndex((from) => stepDeck(from, action, count));
  return { current: Math.min(index, Math.max(count - 1, 0)), go };
}

// The deck takes focus on mount, so the arrow keys work before anything is clicked.
function useFocusOnMount(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, [ref]);
}

function handleDeckKey(event: KeyboardEvent<HTMLElement>, go: Deck["go"]) {
  const action = keyAction(event.key);
  if (action === null) {
    return;
  }
  // Space on a focused button presses that button.
  if (event.key === " " && event.target !== event.currentTarget) {
    return;
  }
  event.preventDefault();
  go(action);
}

type Ground = (typeof tokens.storyGrounds)[number];

type GroundStyle = CSSProperties & Record<"--ground" | "--ink" | "--ink-muted", string>;

function groundAt(index: number): Ground {
  const count = tokens.storyGrounds.length;
  return tokens.storyGrounds[((index % count) + count) % count];
}

function groundStyle(ground: Ground): GroundStyle {
  return { "--ground": ground.ground, "--ink": ground.ink, "--ink-muted": ground.inkMuted };
}

interface ArrowProps {
  direction: "previous" | "next";
}

function Arrow({ direction }: ArrowProps) {
  const path = direction === "previous" ? "M10 3 5 8l5 5" : "M6 3l5 5-5 5";
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

interface DeckBarProps {
  title: string;
  // "Card 2 of 6", "Slide 3 of 12".
  position: string;
  noun: string;
  current: number;
  count: number;
  go: Deck["go"];
  children?: ReactNode;
}

// The arrows stay focusable at either end, `aria-disabled` rather than `disabled`, so focus and
// the arrow keys stay in the deck.
function DeckBar({ title, position, noun, current, count, go, children }: DeckBarProps) {
  return (
    <header className={styles.deckBar}>
      <p className={styles.deckTitle}>{title}</p>
      <div className={styles.deckControls}>
        <span className={styles.position} aria-live="polite">
          {position}
        </span>
        {children}
        <button
          type="button"
          className={styles.iconButton}
          aria-label={`Previous ${noun}`}
          aria-disabled={current === 0}
          onClick={() => go("previous")}
        >
          <Arrow direction="previous" />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={`Next ${noun}`}
          aria-disabled={current >= count - 1}
          onClick={() => go("next")}
        >
          <Arrow direction="next" />
        </button>
      </div>
    </header>
  );
}

interface CardPlace {
  index: number;
  count: number;
  current: number;
}

const CardContext = createContext<CardPlace>({ index: 0, count: 1, current: 0 });

interface StoryCardsProps {
  // The story's name: "Your 2025 in bookings".
  title: string;
  // One `Card` per claim, in the order that builds the story.
  children: ReactNode;
}

type TrackStyle = CSSProperties & Record<"--story-index", string>;

// Full-screen cards, one in focus and its neighbours peeking: arrow keys, a swipe, or a tap on
// either side of the card move through them.
export function StoryCards({ title, children }: StoryCardsProps) {
  const cards = Children.toArray(children);
  const count = cards.length;
  const { current, go } = useDeck(count);
  const deckRef = useRef<HTMLElement>(null);
  const pressX = useRef<number | null>(null);
  useFocusOnMount(deckRef);

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const startX = pressX.current;
    pressX.current = null;
    if (startX === null) {
      return;
    }
    if (event.target instanceof Element && event.target.closest(INTERACTIVE_SELECTOR)) {
      return;
    }
    const { left, width } = event.currentTarget.getBoundingClientRect();
    go(pointerAction(startX, event.clientX, left, width));
  }

  const trackStyle: TrackStyle = { "--story-index": String(current) };

  return (
    <section
      ref={deckRef}
      className={styles.cards}
      aria-roledescription="story"
      aria-label={title}
      tabIndex={0}
      onKeyDown={(event) => handleDeckKey(event, go)}
    >
      <DeckBar
        title={title}
        position={`Card ${current + 1} of ${count}`}
        noun="card"
        current={current}
        count={count}
        go={go}
      />
      <div
        className={styles.stage}
        onPointerDown={(event) => {
          pressX.current = event.clientX;
        }}
        onPointerUp={handlePointerUp}
      >
        <div className={styles.track} style={trackStyle}>
          {cards.map((card, index) => (
            <CardContext.Provider key={index} value={{ index, count, current }}>
              {card}
            </CardContext.Provider>
          ))}
        </div>
      </div>
    </section>
  );
}

interface CardProps {
  // The claim with its number, never a topic: "You sold 41,200 cups".
  headline: ReactNode;
  // The one element at display size: a `Figure`, a `Ranking` or an `HourClock`.
  figure?: ReactNode;
  // Which of `tokens.storyGrounds` fills the card; by default the next one along.
  ground?: number;
  // A sentence or two from the data, under the figure.
  children?: ReactNode;
}

export function Card({ headline, figure, ground, children }: CardProps) {
  const { index, count, current } = useContext(CardContext);
  const isCurrent = index === current;

  return (
    <article
      className={styles.card}
      style={groundStyle(groundAt(ground ?? index))}
      data-current={isCurrent}
      aria-hidden={!isCurrent}
      inert={!isCurrent}
    >
      <div className={styles.ticks} aria-hidden="true">
        {Array.from({ length: count }, (_, tick) => (
          <span key={tick} className={styles.tick} data-filled={tick <= index} />
        ))}
      </div>
      <h2 className={styles.cardHeadline}>{headline}</h2>
      {figure && <div className={styles.cardFigure}>{figure}</div>}
      {children && <div className={styles.cardBody}>{children}</div>}
    </article>
  );
}

interface SlidePlace {
  index: number;
  count: number;
  title: string;
  notesShown: boolean;
}

const SlideContext = createContext<SlidePlace>({
  index: 0,
  count: 1,
  title: "",
  notesShown: true,
});

interface SlidesProps {
  // The deck's name, shown on every slide's footer: "Q3 2025 board review".
  title: string;
  // One `Slide` per headline number.
  children: ReactNode;
}

// 16:9 slides one at a time, with a counter, arrow keys and a speaker notes toggle.
export function Slides({ title, children }: SlidesProps) {
  const slides = Children.toArray(children);
  const count = slides.length;
  const { current, go } = useDeck(count);
  const [notesShown, setNotesShown] = useState(true);
  const deckRef = useRef<HTMLElement>(null);
  useFocusOnMount(deckRef);

  return (
    <section
      ref={deckRef}
      className={styles.deck}
      aria-roledescription="slide deck"
      aria-label={title}
      tabIndex={0}
      onKeyDown={(event) => handleDeckKey(event, go)}
    >
      <DeckBar
        title={title}
        position={`Slide ${current + 1} of ${count}`}
        noun="slide"
        current={current}
        count={count}
        go={go}
      >
        <button
          type="button"
          className={styles.textButton}
          aria-pressed={notesShown}
          onClick={() => setNotesShown(!notesShown)}
        >
          Speaker notes
        </button>
      </DeckBar>
      <SlideContext.Provider value={{ index: current, count, title, notesShown }}>
        {slides[current]}
      </SlideContext.Provider>
    </section>
  );
}

interface SlideProps {
  // The claim with its number: "Net revenue grew 12% to $1.2M".
  headline: ReactNode;
  // The one headline number, a `Figure`, or one chart in a `Figure`.
  figure?: ReactNode;
  // What the presenter says over the slide, from the same queries as the slide.
  notes?: ReactNode;
  // Fills the slide with one of `tokens.storyGrounds`: the title slide and section openers.
  ground?: number;
  // One supporting line, or a short `Ranking`.
  children?: ReactNode;
}

export function Slide({ headline, figure, notes, ground, children }: SlideProps) {
  const { index, count, title, notesShown } = useContext(SlideContext);
  const style = ground === undefined ? undefined : groundStyle(groundAt(ground));

  return (
    <div className={styles.slideStage}>
      <article
        className={styles.slide}
        style={style}
        data-ground={ground !== undefined}
        aria-label={`Slide ${index + 1} of ${count}`}
      >
        <h2 className={styles.slideHeadline}>{headline}</h2>
        {figure && <div className={styles.slideFigure}>{figure}</div>}
        {children && <div className={styles.slideBody}>{children}</div>}
        <footer className={styles.slideFooter}>
          <span>{title}</span>
          <span>{index + 1}</span>
        </footer>
      </article>
      {notes && notesShown && (
        <aside className={styles.notes} aria-label="Speaker notes">
          <p className={styles.notesLabel}>Speaker notes</p>
          <div>{notes}</div>
        </aside>
      )}
    </div>
  );
}

// The section being read: the last one whose top has passed the reading line.
export function activeSection(tops: number[], line: number): number {
  return tops.reduce((active, top, index) => (top <= line ? index : active), 0);
}

// How far through the story the reader is, from 0 to 1.
export function readProgress(top: number, height: number, viewport: number): number {
  const scrollable = height - viewport;
  if (scrollable <= 0) {
    return 1;
  }
  return Math.min(Math.max(-top / scrollable, 0), 1);
}

// The story's own words: a figure's chart draws its labels and styles as text, which no one reads
// through, so a long read of charts would otherwise count hundreds of minutes.
export function proseText(root: Element): string {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const words: string[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const outsideFigures = node.parentElement?.closest("figure, style, script") === null;
    if (outsideFigures && node.textContent !== null) {
      words.push(node.textContent);
    }
  }
  return words.join(" ");
}

export function readingMinutes(text: string): number {
  const words = text.split(/\s+/).filter((word) => word.length > 0).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

interface StorySections {
  labels: string[];
  active: number;
  progress: number;
  minutes: number;
  goTo: (index: number) => void;
}

function sameLabels(first: string[], second: string[]): boolean {
  return first.length === second.length && first.every((label, index) => label === second[index]);
}

// Reads the story's `Chapter`s from the page, wherever they are nested, and follows the scroll of
// any scrolling ancestor.
function useStorySections(rootRef: RefObject<HTMLElement | null>): StorySections {
  const [labels, setLabels] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const [progress, setProgress] = useState(0);
  const [minutes, setMinutes] = useState(1);

  function sectionElements(): HTMLElement[] {
    const root = rootRef.current;
    return root ? [...root.querySelectorAll<HTMLElement>(SECTION_SELECTOR)] : [];
  }

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const collect = () => {
      const found = sectionElements()
        .map((element) => element.dataset.storySection)
        .filter((label): label is string => label !== undefined);
      setLabels((previous) => (sameLabels(previous, found) ? previous : found));
      setMinutes(readingMinutes(proseText(root)));
    };
    collect();
    const observer = new MutationObserver(collect);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const update = () => {
      const root = rootRef.current;
      if (!root) {
        return;
      }
      const tops = sectionElements().map((element) => element.getBoundingClientRect().top);
      const rect = root.getBoundingClientRect();
      setActive(activeSection(tops, window.innerHeight * READING_LINE_SHARE));
      setProgress(readProgress(rect.top, rect.height, window.innerHeight));
    };
    update();
    // A scroll event doesn't bubble, but the window sees it while capturing, whichever element scrolls.
    window.addEventListener("scroll", update, { capture: true, passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, { capture: true });
      window.removeEventListener("resize", update);
    };
  }, []);

  function goTo(index: number) {
    const element = sectionElements()[index];
    if (!element) {
      return;
    }
    element.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "start",
    });
    setActive(index);
  }

  return { labels, active, progress, minutes, goTo };
}

interface ChapterProps {
  // Its short name in the contents rail: "Rocky worlds", "The hotels".
  label: string;
  // The claim with its number, never a topic label: "Annual plans outsold monthly in every region".
  headline: ReactNode;
  // Prose with live numbers in `Num`, and one `Figure` per claim.
  children: ReactNode;
}

// A chapter of a `LongRead`.
export function Chapter({ label, headline, children }: ChapterProps) {
  return (
    <section className={styles.chapter} data-story-section={label} aria-label={label}>
      <p className={styles.kicker}>{label}</p>
      <h2 className={styles.chapterHeadline}>{headline}</h2>
      <div className={styles.chapterBody}>{children}</div>
    </section>
  );
}

interface NumProps {
  // A live value from a query, formatted through src/format.ts.
  children: string;
}

// A number inside a sentence, set off from the prose.
export function Num({ children }: NumProps) {
  return <strong className={styles.num}>{children}</strong>;
}

interface ProgressBarProps {
  progress: number;
}

type ProgressStyle = CSSProperties & Record<"--progress", string>;

function ProgressBar({ progress }: ProgressBarProps) {
  const style: ProgressStyle = { "--progress": String(progress) };
  return (
    <div className={styles.progress} aria-hidden="true">
      <span className={styles.progressFill} style={style} />
    </div>
  );
}

interface LongReadProps {
  // The story's name, as a claim or a title: "A year of bookings, measured".
  title: string;
  // One or two sentences under the title, written from the data.
  standfirst?: ReactNode;
  // One `Chapter` per claim, in the order that builds the argument.
  children: ReactNode;
}

// A calm reading column about 65 characters wide, chapters numbered in a contents rail beside it
// at desktop width, and a reading progress bar along the top.
export function LongRead({ title, standfirst, children }: LongReadProps) {
  const rootRef = useRef<HTMLElement>(null);
  const { labels, active, progress, minutes, goTo } = useStorySections(rootRef);

  return (
    <article ref={rootRef} className={styles.longRead}>
      <div className={styles.runningHead}>
        <ProgressBar progress={progress} />
        <div className={styles.runningHeadRow}>
          <span className={styles.runningTitle}>{title}</span>
          <span className={styles.readingTime}>Long read · {minutes} min</span>
        </div>
      </div>
      <div className={styles.readLayout}>
        <nav className={styles.rail} aria-label="Contents">
          <p className={styles.railTitle}>Contents</p>
          <ol className={styles.railList}>
            {labels.map((label, index) => (
              <li key={`${index}-${label}`}>
                <button
                  type="button"
                  className={styles.railItem}
                  aria-current={index === active ? "true" : undefined}
                  onClick={() => goTo(index)}
                >
                  <span className={styles.railNumber}>{String(index + 1).padStart(2, "0")}</span>
                  {label}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className={styles.column}>
          <header className={styles.opening}>
            <h1 className={styles.storyTitle}>{title}</h1>
            {standfirst && <p className={styles.standfirst}>{standfirst}</p>}
          </header>
          {children}
        </div>
      </div>
    </article>
  );
}

interface FigureCaption {
  // What the number counts, in words: "cups sold", "Net revenue".
  label: string;
  // The complete window it covers: `formatWindow(completeWindow(…))`, "Jan 1 – Dec 31, 2025".
  period: string;
  // What makes it news, from the data: a change or a comparison ("+14% on 2024").
  note: string | ReactElement;
  // The question or metric behind it: "Orders · sum of cups".
  source: string;
}

interface NumberFigureProps extends FigureCaption {
  // The number, formatted through src/format.ts; `null` while its query loads.
  value: string | null;
  children?: never;
}

interface VisualFigureProps extends FigureCaption {
  value?: never;
  // A `StoryChart`, or an `HourClock` or `Ranking` where Metabase can't draw it.
  children: ReactNode;
}

type FigureProps = NumberFigureProps | VisualFigureProps;

type FigureValueStyle = CSSProperties & Record<"--figure-chars", string>;

// Few enough characters that a short number doesn't grow past the display size.
const MIN_FIGURE_CHARS = 4;

interface FigureValueProps {
  value: string | null;
}

function FigureValue({ value }: FigureValueProps) {
  if (value === null) {
    return <span className={styles.figureSkeleton} aria-hidden="true" />;
  }
  const style: FigureValueStyle = {
    "--figure-chars": String(Math.max(value.length, MIN_FIGURE_CHARS)),
  };
  return (
    <span className={styles.figureValue} style={style}>
      {value}
    </span>
  );
}

// A number or a visual with what it means: what it counts, the period, why it matters and where
// it comes from. A story shows no number without them.
export function Figure(props: FigureProps) {
  const { label, period, note, source } = props;
  const visual =
    props.value === undefined ? (
      <div className={styles.figureVisual}>{props.children}</div>
    ) : (
      <FigureValue value={props.value} />
    );

  return (
    <figure className={styles.figure}>
      {visual}
      <figcaption className={styles.figureCaption}>
        <span className={styles.figureLabel}>{label}</span>
        <span className={styles.figureNote}>{note}</span>
        <span className={styles.figureMeta}>
          <span className={styles.figureSource}>{source}</span>
          <span>{period}</span>
        </span>
      </figcaption>
    </figure>
  );
}

interface StoryChartProps {
  height: number;
  // `(width) => <StaticQuestion card={card} width={width} height={height} />`.
  children: (width: number) => ReactNode;
}

// A Metabase question on a story: straight on the paper, or on a plate in the SDK theme's own
// ground where a card or slide fills itself, so its labels read on any color.
export function StoryChart({ height, children }: StoryChartProps) {
  return (
    <div className={styles.plate}>
      <ChartFrame height={height}>{children}</ChartFrame>
    </div>
  );
}

interface RankItem {
  // A name joined in the query, through `displayName`.
  name: string;
  // Its number, formatted through src/format.ts.
  value: string;
  // A second line, such as the hotel or the category.
  detail?: string;
}

interface RankingProps {
  // What is ranked, for screen readers: "Top room types by nights booked".
  label: string;
  // Sorted by the query, the first one first.
  items: RankItem[];
  limit?: number;
}

export function Ranking({ label, items, limit = DEFAULT_RANKING_LIMIT }: RankingProps) {
  return (
    <ol className={styles.ranking} aria-label={label}>
      {items.slice(0, limit).map((item, index) => (
        <li key={`${index}-${item.name}`} className={styles.rankItem}>
          <span className={styles.rankNumber}>{index + 1}</span>
          <span className={styles.rankText}>
            <span className={styles.rankName}>{item.name}</span>
            {item.detail && <span className={styles.rankDetail}>{item.detail}</span>}
          </span>
          <span className={styles.rankValue}>{item.value}</span>
        </li>
      ))}
    </ol>
  );
}

interface HourValue {
  // 0 to 23, from a query broken out by hour of day.
  hour: number;
  value: number;
}

interface ClockBar {
  hour: number;
  // Clockwise from midnight at the top.
  angle: number;
  // The bar's share of the longest one, from 0 to 1.
  length: number;
  peak: boolean;
}

// One bar per hour; an hour the query has no row for had none, so its bar is empty.
export function clockBars(rows: HourValue[]): ClockBar[] {
  const byHour = new Map(rows.map((row) => [row.hour, row.value]));
  const values = Array.from({ length: HOURS_PER_DAY }, (_, hour) => byHour.get(hour) ?? 0);
  const max = Math.max(...values);
  return values.map((value, hour) => ({
    hour,
    angle: hour * DEGREES_PER_HOUR,
    length: max > 0 ? value / max : 0,
    peak: max > 0 && value === max,
  }));
}

interface ClockPoint {
  x: number;
  y: number;
}

function clockPoint(angle: number, radius: number): ClockPoint {
  const radians = (angle * Math.PI) / 180;
  return { x: Math.sin(radians) * radius, y: -Math.cos(radians) * radius };
}

interface HourClockProps {
  // What it shows, for screen readers: "Orders by hour of day, 2025".
  label: string;
  rows: HourValue[];
}

// A 24-hour clock of when something happens, midnight at the top, the busiest hour named in the
// middle: a shape no Metabase question draws.
export function HourClock({ label, rows }: HourClockProps) {
  const bars = clockBars(rows);
  const peak = bars.find((bar) => bar.peak);
  const reach = CLOCK_OUTER_RADIUS - CLOCK_INNER_RADIUS;

  return (
    <svg className={styles.clock} viewBox="-124 -124 248 248" role="img" aria-label={label}>
      {bars.map((bar) => {
        const start = clockPoint(bar.angle, CLOCK_INNER_RADIUS);
        const track = clockPoint(bar.angle, CLOCK_OUTER_RADIUS);
        const end = clockPoint(bar.angle, CLOCK_INNER_RADIUS + bar.length * reach);
        return (
          <g key={bar.hour}>
            <line
              x1={start.x}
              y1={start.y}
              x2={track.x}
              y2={track.y}
              className={styles.clockTrack}
            />
            {bar.length > 0 && (
              <line
                x1={start.x}
                y1={start.y}
                x2={end.x}
                y2={end.y}
                className={styles.clockBar}
                data-peak={bar.peak}
              />
            )}
          </g>
        );
      })}
      {CLOCK_LABEL_HOURS.map((hour) => {
        const point = clockPoint(hour * DEGREES_PER_HOUR, CLOCK_LABEL_RADIUS);
        return (
          <text key={hour} x={point.x} y={point.y} className={styles.clockLabel}>
            {formatHour(hour)}
          </text>
        );
      })}
      {peak && (
        <text x={0} y={0} className={styles.clockPeak}>
          {formatHour(peak.hour)}
        </text>
      )}
    </svg>
  );
}
