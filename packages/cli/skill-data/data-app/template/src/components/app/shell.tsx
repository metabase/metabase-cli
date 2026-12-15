import { cn } from "@/lib/utils";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

// Panels float on a soft shadow or sit flat on hairlines, one choice per app.
export type Elevation = "shadow" | "hairline";
// `page` centres the content at a reading width; `full` gives it the screen.
export type PageWidth = "page" | "full";

const WIDTH: Record<PageWidth, string> = {
  page: "max-w-page",
  full: "max-w-none",
};

function ChartGlyph() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 10.5 5.5 7l2.5 2.5L12 4" />
    </svg>
  );
}

interface AppShellProps {
  // The app's name, in the top bar.
  name: string;
  // A 14px inline SVG; a chart line by default.
  mark?: ReactNode;
  // The page's period control, a `RangeBar` or a `PeriodPicker`: on the bar's right, and on a
  // phone on its own row under the name, the width of the screen.
  period?: ReactNode;
  // `false` drops the top bar.
  bar?: boolean;
  elevation?: Elevation;
  width?: PageWidth;
  children: ReactNode;
}

// The page: a white top bar under a hairline, then the content, one column whose blocks sit a
// region's gap apart. Inside `AppRoot`.
export function AppShell({
  name,
  mark = <ChartGlyph />,
  period,
  bar = true,
  elevation = "shadow",
  width = "page",
  children,
}: AppShellProps) {
  return (
    <div data-elevation={elevation} className="min-h-screen bg-page text-body text-ink">
      {bar && (
        <header className="sticky top-0 z-20 border-b border-border bg-surface">
          <div
            className={cn(
              "mx-auto flex flex-wrap items-center justify-between gap-x-4 px-gutter-phone sm:h-14 sm:flex-nowrap sm:px-gutter",
              WIDTH[width],
            )}
          >
            <div className="flex h-14 min-w-0 items-center gap-2.5">
              <span className="grid size-[26px] shrink-0 place-items-center rounded-lg bg-mark text-on-mark">
                {mark}
              </span>
              <span className="truncate text-card-title font-[650]">{name}</span>
            </div>
            {period && (
              <div
                data-slot="period-row"
                className="flex min-w-0 max-sm:w-full max-sm:pb-2.5 max-sm:*:w-full"
              >
                {period}
              </div>
            )}
          </div>
        </header>
      )}
      <main
        className={cn(
          "mx-auto flex flex-col gap-region px-gutter-phone pt-6 pb-10 sm:px-gutter sm:pt-9 sm:pb-14",
          WIDTH[width],
        )}
      >
        {!bar && <h1 className="sr-only">{name}</h1>}
        {children}
      </main>
    </div>
  );
}

interface LeadProps {
  children: ReactNode;
}

// The page's opening block, read as one: its header, the headline numbers and the chart they
// switch, closer together than the sections after it.
export function Lead({ children }: LeadProps) {
  return <div className="flex flex-col gap-3 sm:gap-4">{children}</div>;
}

interface PageHeaderProps {
  title: string;
  // One sentence from the data (`summarySentence`): what the figures cover, or the headline, its
  // live figures in `Num`. A `LoadError` placed `inline` when its query fails; `null` while it
  // loads.
  sentence: ReactNode | null;
  // One secondary action, or the one filter the request names, on the right.
  actions?: ReactNode;
}

export function PageHeader({ title, sentence, actions }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-1">
      <div className="min-w-0">
        <h1 className="text-title text-balance max-sm:text-2xl">{title}</h1>
        <div aria-live="polite" className="mt-2 max-w-[80ch]">
          {sentence === null ? (
            <Skeleton className="h-[18px] w-72 max-w-full" />
          ) : (
            <div className="text-lead text-ink-secondary">{sentence}</div>
          )}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

export type ColumnsLayout = "stack" | "pair" | "wide-narrow" | "thirds";

const COLUMNS_GRID: Record<ColumnsLayout, string> = {
  stack: "grid-cols-1",
  pair: "md:grid-cols-2",
  "wide-narrow": "md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]",
  thirds: "md:grid-cols-3",
};

interface ColumnsProps {
  // `pair`: two side by side at one height. `wide-narrow`: a trend beside one breakdown. `thirds`:
  // three across. `stack`: one per row. Every layout stacks under 900px.
  layout: ColumnsLayout;
  // Names the group for a screen reader, when its items act together.
  label?: string;
  children: ReactNode;
}

// Panels side by side, a region's gap apart.
export function Columns({ layout, label, children }: ColumnsProps) {
  return (
    <div
      role={label === undefined ? undefined : "group"}
      aria-label={label}
      className={cn("grid grid-cols-1 gap-region", COLUMNS_GRID[layout])}
    >
      {children}
    </div>
  );
}

interface SplitProps {
  // The figure: a chart.
  figure: ReactNode;
  // What sits beside it: its `Legend`, a `FigureList`.
  aside: ReactNode;
}

// A chart beside its legend inside one panel, the legend a little wider; stacked on a phone.
export function Split({ figure, aside }: SplitProps) {
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
      <div className="min-w-0 sm:flex-10 sm:basis-0">{figure}</div>
      <div className="min-w-0 sm:flex-11 sm:basis-0">{aside}</div>
    </div>
  );
}

interface SectionProps {
  // Named for the subject it holds ("Regions", "What sold"), never a chart type.
  title: string;
  note?: ReactNode;
  // How its panels sit: `Columns`' layouts.
  layout?: ColumnsLayout;
  children: ReactNode;
}

// A subject's group of panels, a section's gap below the one before it.
export function Section({ title, note, layout = "pair", children }: SectionProps) {
  return (
    <section aria-label={title} className="mt-4 sm:mt-8">
      <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-section">{title}</h2>
        {note && <p className="text-label text-ink-secondary">{note}</p>}
      </div>
      <Columns layout={layout}>{children}</Columns>
    </section>
  );
}

export type PanelPadding = "default" | "flush" | "document";

const PANEL_PADDING: Record<PanelPadding, string> = {
  default: "px-3.5 pt-3.5 pb-3 sm:px-5 sm:pt-[18px] sm:pb-4",
  flush: "p-0",
  document: "p-7 sm:p-9",
};

interface PanelHeadProps {
  title: ReactNode;
  // What the title leaves out: the scope ("Top 10"), how to read it, or the picked value.
  caption?: ReactNode;
  // A control that changes only this panel ("Lowest / Highest"), in the caption's place.
  control?: ReactNode;
  className?: string;
}

export function PanelHead({ title, caption, control, className }: PanelHeadProps) {
  return (
    <div
      className={cn(
        "mb-2.5 flex flex-wrap justify-between gap-x-4 gap-y-1",
        control ? "items-center" : "items-baseline",
        className,
      )}
    >
      <h3 className="min-w-0 text-card-title">{title}</h3>
      {control ??
        (caption && <p className="text-label whitespace-nowrap text-ink-secondary">{caption}</p>)}
    </div>
  );
}

interface PanelProps {
  title?: ReactNode;
  caption?: ReactNode;
  control?: ReactNode;
  padding?: PanelPadding;
  className?: string;
  children: ReactNode;
}

const InPanel = createContext(false);

// The one card: the app's elevation on the page (shadcn's `Card`, themed). Inside another panel,
// such as a chart in a record, it draws flat as a part of that card: never a card in a card.
export function Panel({
  title,
  caption,
  control,
  padding = "default",
  className,
  children,
}: PanelProps) {
  const nested = useContext(InPanel);
  const head = title !== undefined && (
    <PanelHead title={title} caption={caption} control={control} />
  );
  if (nested) {
    return (
      <div data-slot="panel" className={cn("flex min-w-0 flex-col", className)}>
        {head}
        {children}
      </div>
    );
  }
  return (
    <Card className={cn("min-w-0 gap-0 py-0", PANEL_PADDING[padding], className)}>
      <InPanel.Provider value>
        {head}
        {children}
      </InPanel.Provider>
    </Card>
  );
}
