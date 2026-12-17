import { cn } from "@/lib/utils";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { ChartFrame } from "@/kit/ui";

// The chapter being read is the last whose top has passed this share of the viewport.
const READ_LINE = 0.3;
const WORDS_PER_MINUTE = 230;
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
// A figure's value fits its column: at most this size, smaller as it grows longer.
const VALUE_MAX = 56;
const VALUE_FIT = 320;
const VALUE_MIN_CHARS = 4;

export interface ChapterEntry {
  id: string;
  // The short name the rail shows: "The hotels".
  label: string;
}

export interface ReadingPosition {
  current: string | null;
  // 0 to 1.
  progress: number;
}

// Where the reader is: the chapter whose top last passed the read line, or the last chapter once
// the article's end is in view, as a short closing chapter's top never reaches the line; and how
// far through.
export function readingPosition(
  chapterTops: readonly (readonly [string, number])[],
  articleTop: number,
  articleHeight: number,
  viewportHeight: number,
): ReadingPosition {
  let current: string | null = null;
  for (const [id, top] of chapterTops) {
    if (top <= viewportHeight * READ_LINE) {
      current = id;
    }
  }
  const travel = articleHeight - viewportHeight;
  const progress = travel <= 0 ? 1 : Math.min(1, Math.max(0, -articleTop / travel));
  const last = chapterTops[chapterTops.length - 1];
  if (progress === 1 && last !== undefined) {
    return { current: last[0], progress };
  }
  return { current, progress };
}

// Whole minutes at a reading pace, counting the prose only: a chart's labels are text too.
export function readingMinutes(words: number): number {
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

function proseWords(root: HTMLElement): number {
  const copy = root.cloneNode(true);
  if (!(copy instanceof HTMLElement)) {
    return 0;
  }
  for (const figure of copy.querySelectorAll("figure")) {
    figure.remove();
  }
  const text = copy.textContent;
  if (text === null) {
    return 0;
  }
  return text.split(/\s+/).filter(Boolean).length;
}

interface ContentsRailProps {
  chapters: readonly ChapterEntry[];
  current: string | null;
}

// The chapters as jumps, the one being read marked.
export function ContentsRail({ chapters, current }: ContentsRailProps) {
  return (
    <nav aria-label="Contents" className="sticky top-22 self-start max-md:hidden">
      <p className="mb-3 text-kicker text-[var(--story-ink-muted)] uppercase">Contents</p>
      <ol className="flex flex-col border-l border-[color-mix(in_srgb,var(--story-ink)_14%,transparent)]">
        {chapters.map((chapter, index) => {
          const reading = chapter.id === current;
          return (
            <li key={chapter.id}>
              <button
                type="button"
                aria-current={reading}
                onClick={() =>
                  document.getElementById(chapter.id)?.scrollIntoView({
                    block: "start",
                    behavior: window.matchMedia(REDUCED_MOTION).matches ? "auto" : "smooth",
                  })
                }
                className={cn(
                  "-ml-px flex w-full gap-2 border-l-2 border-transparent px-3 py-1.5 text-left text-[0.9375rem] text-[var(--story-ink-muted)] hover:text-[var(--story-ink)]",
                  reading &&
                    "border-[var(--story-accent,var(--app-accent))] font-semibold text-[var(--story-ink)]",
                )}
              >
                <span className="tabular-nums">{String(index + 1).padStart(2, "0")}</span>
                <span>{chapter.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

interface ArticleProps {
  // A claim or a name: "A year that peaked in March".
  title: string;
  // One or two sentences from the data; `null` while its numbers load.
  standfirst: ReactNode | null;
  // Every chapter, in order, for the rail.
  chapters: readonly ChapterEntry[];
  // The `Chapter`s.
  children: ReactNode;
}

// A long read: a quiet running head with the reading time and a progress bar, the contents rail
// beside a column under 70 characters, on the story's paper.
export function Article({ title, standfirst, chapters, children }: ArticleProps) {
  const articleRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<ReadingPosition>({ current: null, progress: 0 });
  const [minutes, setMinutes] = useState(1);

  useEffect(() => {
    const update = () => {
      const article = articleRef.current;
      if (article === null) {
        return;
      }
      const box = article.getBoundingClientRect();
      const tops = chapters.flatMap((chapter): (readonly [string, number])[] => {
        const element = document.getElementById(chapter.id);
        return element === null ? [] : [[chapter.id, element.getBoundingClientRect().top]];
      });
      setPosition(readingPosition(tops, box.top, box.height, window.innerHeight));
      setMinutes(readingMinutes(proseWords(article)));
    };
    update();
    // A scroll event doesn't bubble: the window sees it while capturing, whichever element scrolls.
    window.addEventListener("scroll", update, { capture: true, passive: true });
    window.addEventListener("resize", update);
    // Prose and charts that arrive after the first render grow the article without a scroll. jsdom
    // has no ResizeObserver.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    if (articleRef.current !== null) {
      observer?.observe(articleRef.current);
    }
    return () => {
      window.removeEventListener("scroll", update, { capture: true });
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, [chapters]);

  return (
    <div className="min-h-screen bg-[var(--story-paper)] font-[family-name:var(--font-story)] text-[var(--story-ink)]">
      <header className="sticky top-0 z-20 border-b border-[color-mix(in_srgb,var(--story-ink)_14%,transparent)] bg-[var(--story-paper)]">
        <div
          className="h-[3px] origin-left bg-[var(--story-accent,var(--app-accent))]"
          style={{ transform: `scaleX(${position.progress})` }}
          aria-hidden="true"
        />
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-3 md:px-8">
          <span className="min-w-0 truncate text-lg italic">{title}</span>
          <span className="text-sm whitespace-nowrap text-[var(--story-ink-muted)] tabular-nums">
            Long read · {minutes} min
          </span>
        </div>
      </header>
      <div className="mx-auto grid justify-center gap-16 px-4 pt-6 pb-16 md:grid-cols-[12.5rem_minmax(0,var(--container-measure))] md:px-8 md:pt-12 md:pb-24">
        <ContentsRail chapters={chapters} current={position.current} />
        <div ref={articleRef} className="min-w-0 [counter-reset:chapter]">
          <h1 className="text-display text-balance">{title}</h1>
          <div className="mt-4 mb-6">
            {standfirst === null ? (
              <Skeleton className="h-16 w-full" />
            ) : (
              <p className="text-standfirst text-[var(--story-ink-muted)]">{standfirst}</p>
            )}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

interface ChapterProps {
  // Matches its `ChapterEntry`.
  id: string;
  // The kicker after "Chapter n ·": "The hotels".
  label: string;
  // A claim with its number: "Annual plans outsold monthly in every region after March".
  headline: ReactNode;
  // Two to four short paragraphs, numbers in `Num accent`, then one `Figure`.
  children: ReactNode;
}

export function Chapter({ id, label, headline, children }: ChapterProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-headline`}
      className="scroll-mt-18 pt-12 [counter-increment:chapter]"
    >
      <p className="text-kicker text-brand-ink uppercase before:content-['Chapter_'_counter(chapter)_'_·_']">
        {label}
      </p>
      <h2 id={`${id}-headline`} className="mt-2 mb-5 text-headline text-balance">
        {headline}
      </h2>
      <div className="flex flex-col gap-6 text-read">{children}</div>
    </section>
  );
}

interface FigureProps {
  // One number, formatted; `null` while it loads. Leave it out for a chart-only figure.
  value?: string | null;
  // What it counts: "Cups sold".
  label: string;
  // What makes it news: "the most in any month this year".
  note?: string;
  // Where it comes from: "Orders".
  source: string;
  // The period, `formatWindow(completeWindow(…))`.
  period: string;
  // A chart, given its width: `(width) => <StaticQuestion … width={width} height={chartHeight} />`.
  chart?: (width: number) => ReactNode;
  chartHeight?: number;
}

const DEFAULT_CHART_HEIGHT = 280;

// One number or one chart, with what it means, where it comes from and when: never a number alone.
export function Figure({
  value,
  label,
  note,
  source,
  period,
  chart,
  chartHeight = DEFAULT_CHART_HEIGHT,
}: FigureProps) {
  const chars = Math.max(VALUE_MIN_CHARS, typeof value === "string" ? value.length : 0);
  return (
    <figure className="mt-2 flex flex-col gap-2 border-t-2 border-[var(--story-ink)] pt-4">
      {value === null ? (
        <Skeleton className="h-14 w-3/5 rounded-xl" />
      ) : (
        value !== undefined && (
          <span
            className="font-heading leading-[0.95] font-extrabold tracking-[-0.03em] whitespace-nowrap text-brand-ink tabular-nums"
            style={{ fontSize: `min(${VALUE_MAX}px, ${VALUE_FIT / chars}px)` }}
          >
            {value}
          </span>
        )
      )}
      {chart && (
        <div className="rounded-xl bg-surface p-3">
          <ChartFrame height={chartHeight}>{(width) => chart(width)}</ChartFrame>
        </div>
      )}
      <figcaption className="flex flex-col gap-1 font-sans text-[0.9375rem]">
        <span className="font-semibold">{label}</span>
        {note && <span>{note}</span>}
        <span className="flex flex-wrap items-center gap-2 text-label text-[var(--story-ink-muted)] tabular-nums">
          <span className="rounded-md bg-[color-mix(in_srgb,var(--story-ink)_10%,transparent)] px-2 py-px text-[var(--story-ink)]">
            {source}
          </span>
          {period}
        </span>
      </figcaption>
    </figure>
  );
}
