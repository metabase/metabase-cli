import { cn } from "@/lib/utils";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export type Elevation = "shadow" | "hairline";
export type PageWidth = "narrow" | "page" | "full";

const WIDTH: Record<PageWidth, string> = {
  // `narrow` for a page of one column, such as a form and its record, so the bar ends where it does.
  narrow: "max-w-4xl",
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
  name: string;
  mark?: ReactNode;
  period?: ReactNode;
  bar?: boolean;
  elevation?: Elevation;
  width?: PageWidth;
  children: ReactNode;
}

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

interface PageHeaderProps {
  title: string;
  sentence: ReactNode | null;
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

interface SplitProps {
  figure: ReactNode;
  aside: ReactNode;
}

export function Split({ figure, aside }: SplitProps) {
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
      <div className="min-w-0 sm:flex-10 sm:basis-0">{figure}</div>
      <div className="min-w-0 sm:flex-11 sm:basis-0">{aside}</div>
    </div>
  );
}

export type PanelPadding = "default" | "flush" | "document";

// A flush panel's body runs to the card's edge, but its head keeps a default panel's inset.
const HEAD_INSET = "px-3.5 pt-3.5 sm:px-5 sm:pt-[18px]";

const PANEL_PADDING: Record<PanelPadding, string> = {
  default: `${HEAD_INSET} pb-3 sm:pb-4`,
  flush: "p-0",
  document: "p-7 sm:p-9",
};

interface PanelHeadProps {
  title: ReactNode;
  caption?: ReactNode;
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
      {control ?? (caption && <p className="min-w-0 text-label text-ink-secondary">{caption}</p>)}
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
    <PanelHead
      title={title}
      caption={caption}
      control={control}
      className={padding === "flush" && !nested ? HEAD_INSET : undefined}
    />
  );
  if (nested) {
    return (
      <div data-slot="panel" className={cn("flex min-w-0 flex-col", className)}>
        {head}
        {children}
      </div>
    );
  }
  // Beside a taller card it ends where its content does, unless a chart is its own child: only then
  // does the chart grow to fill it. A chart under a wrapper of the app's keeps its height.
  return (
    <Card
      className={cn(
        "h-fit min-w-0 gap-0 py-0 has-[>[data-metabase]]:h-auto",
        PANEL_PADDING[padding],
        className,
      )}
    >
      <InPanel.Provider value>
        {head}
        {children}
      </InPanel.Provider>
    </Card>
  );
}
