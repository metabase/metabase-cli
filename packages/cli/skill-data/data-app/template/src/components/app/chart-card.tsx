import { useId, useMemo } from "react";
import type { ReactNode } from "react";
import { StaticQuestion } from "@metabase/embedding-sdk-react";
import type { MetabaseCard } from "@metabase/embedding-sdk-react";
import type {
  MetabaseQueryObject,
  UseMetabaseQueryObjectResult,
} from "@metabase/embedding-sdk-react/data-app";

import { Skeleton } from "@/components/ui/skeleton";
import { trendOfQuery } from "@/kit/periods";
import type { QueryTrend, WindowEnd } from "@/kit/periods";
import { ChartFrame, useNarrow } from "@/kit/ui";

import { LoadError } from "./load-error";
import { Panel } from "./shell";

// A chart's height by its job, desktop then phone: the full-width trend, a chart in a pair, a
// scatter or a long ranking (`tall`), a short bar chart (`compact`), and a small trend inside a
// record or beside a number (`spark`).
const CHART_HEIGHTS = {
  trend: [260, 220],
  pair: [280, 240],
  tall: [320, 260],
  compact: [240, 220],
  spark: [72, 72],
} as const;

// Metabase draws a table's header and each row at these heights.
const TABLE_HEADER = 40;
const TABLE_ROW = 36;

export type ChartSize = keyof typeof CHART_HEIGHTS;

// A Metabase table is as tall as its header and the rows its query is limited to.
export interface TableSize {
  tableRows: number;
}

export function chartHeight(size: ChartSize | TableSize, narrow: boolean): number {
  if (typeof size === "object") {
    return TABLE_HEADER + TABLE_ROW * size.tableRows;
  }
  const [desktop, phone] = CHART_HEIGHTS[size];
  return narrow ? phone : desktop;
}

interface ChartCardProps {
  // A noun phrase for what it draws: "Net revenue by month".
  title: string;
  // The scope, how to read it, or the picked value: "Apr 2026: $167,393", "One dot per store".
  caption?: ReactNode;
  // A control that changes only this chart, such as a `SegmentedControl`, in the caption's place.
  control?: ReactNode;
  // One sentence under the head, from the data: "Riverside leads, 4.6 stars from 212 reviews."
  summary?: ReactNode;
  // The chart's values in words, for a screen reader, from rows the page already reads: Metabase's
  // charts carry no text of their own.
  description?: string;
  // A `Chart`, or a `Split` of a chart and its `Legend`.
  children: ReactNode;
}

// A chart in a panel with its caption: the title, a note or control on the right, a sentence under
// it, and the chart.
export function ChartCard({
  title,
  caption,
  control,
  summary,
  description,
  children,
}: ChartCardProps) {
  const descriptionId = useId();
  return (
    <section
      aria-label={title}
      aria-describedby={description === undefined ? undefined : descriptionId}
      className="flex min-w-0"
    >
      <Panel title={title} caption={caption} control={control} className="flex-1">
        {description !== undefined && (
          <p id={descriptionId} className="sr-only">
            {description}
          </p>
        )}
        {summary !== undefined && (
          <p className="-mt-1 mb-3 text-body text-ink-secondary tabular-nums">{summary}</p>
        )}
        {children}
      </Panel>
    </section>
  );
}

// Builds the chart's card from its query. Declare it outside the component, or in `useCallback`
// when it reads state: a new function re-runs the question.
export type ChartSpec = (query: MetabaseQueryObject) => MetabaseCard;

interface ChartProps {
  // What `useMetabaseQueryObject` returned.
  result: UseMetabaseQueryObjectResult;
  spec: ChartSpec;
  size: ChartSize | TableSize;
  // What the chart shows when a click can change it, such as the picked measure: it remounts.
  shows?: string;
  // A trend: `{ end: range.trend.lastDay, lastDate }`, so `npm run check:render` can tell a last
  // point the data covers only partway.
  window?: TrendWindow | null;
}

export type TrendWindow = Omit<WindowEnd, "unit">;

// What the frame says of the window: the question's own bucket and its filter's last day, which
// outrank the end the page declares; a chart with no temporal breakout says only that end.
export function frameWindow(
  window: TrendWindow | null,
  trend: QueryTrend | null,
): WindowEnd | null {
  if (window === null) {
    return null;
  }
  if (trend === null) {
    return { ...window, unit: "day" };
  }
  return { end: trend.end ?? window.end, lastDate: window.lastDate, unit: trend.unit };
}

// One Metabase chart at its size's height, held while the query loads and when it fails, so the
// page never jumps: a skeleton, then the chart at the width its column gives it, or "This chart
// didn't load".
export function Chart({ result, spec, size, shows, window = null }: ChartProps) {
  const narrow = useNarrow();
  const height = chartHeight(size, narrow);
  const { query, error } = result;
  const card = useMemo(() => (query === null ? null : spec(query)), [query, spec]);
  const trend = useMemo(() => trendOfQuery(query), [query]);
  if (error !== null && error !== undefined) {
    return (
      <div className="grid" style={{ height }}>
        <LoadError what="This chart" />
      </div>
    );
  }
  if (card === null) {
    return <Skeleton className="w-full rounded-lg" style={{ height }} />;
  }
  return (
    <ChartFrame height={height} shows={shows} window={frameWindow(window, trend)}>
      {(width) => <StaticQuestion card={card} width={width} height={height} />}
    </ChartFrame>
  );
}
