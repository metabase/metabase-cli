import { useId, useMemo } from "react";
import type { ReactNode } from "react";
import { StaticQuestion } from "@metabase/embedding-sdk-react";
import type { MetabaseCard } from "@metabase/embedding-sdk-react";
import type {
  MetabaseQueryObject,
  UseMetabaseQueryObjectResult,
} from "@metabase/embedding-sdk-react/data-app";

import { Skeleton } from "@/components/ui/skeleton";
import { MEASURE_COLOR } from "@/kit/charts";
import type { WindowEnd } from "@/kit/periods";
import { trendOfQuery } from "@/kit/query-trend";
import type { QueryTrend } from "@/kit/query-trend";
import { ChartFrame, useNarrow } from "@/kit/ui";

import { LoadError } from "./load-error";
import { Panel } from "./shell";

// Desktop then phone. Metabase sizes a number by its box: `figure` is its 32px tier on a desktop
// and its 21px tier on a phone.
const CHART_HEIGHTS = {
  trend: [260, 220],
  pair: [280, 240],
  tall: [320, 260],
  compact: [240, 220],
  spark: [72, 72],
  figure: [120, 72],
} as const;

// Metabase draws a table's header and each row at these heights.
const TABLE_HEADER = 40;
const TABLE_ROW = 36;

export type ChartSize = keyof typeof CHART_HEIGHTS;

export interface TableSize {
  tableRows: number;
}

function chartHeight(size: ChartSize | TableSize, narrow: boolean): number {
  if (typeof size === "object") {
    return TABLE_HEADER + TABLE_ROW * size.tableRows;
  }
  const [desktop, phone] = CHART_HEIGHTS[size];
  return narrow ? phone : desktop;
}

interface ChartCardProps {
  title: string;
  caption?: ReactNode;
  control?: ReactNode;
  summary?: ReactNode;
  description?: string;
  children: ReactNode;
}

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
      <Panel title={title} caption={caption} control={control} className="h-auto flex-1">
        {description !== undefined && (
          <p id={descriptionId} className="sr-only">
            {description}
          </p>
        )}
        {summary !== undefined && (
          <p className="-mt-1 mb-3 text-body text-ink-secondary tabular-nums">{summary}</p>
        )}
        {/* A grid row stretches the card to its tallest neighbour: the chart takes that height. */}
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </Panel>
    </section>
  );
}

export type ChartSpec = (query: MetabaseQueryObject) => MetabaseCard;

interface ChartProps {
  result: UseMetabaseQueryObjectResult;
  spec: ChartSpec;
  size: ChartSize | TableSize;
  shows?: string;
  window?: TrendWindow | null;
}

export type TrendWindow = Omit<WindowEnd, "unit">;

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

// Metabase clips a pie's legend to bare percentages at a phone's width, so there a pie's question
// draws as a row chart of the same columns. A row chart colors a measure, not its parts: its bars
// take the measure's color, which Metabase otherwise picks from a hash of the column's name.
export function cardForWidth(card: MetabaseCard, narrow: boolean): MetabaseCard {
  if (!narrow || card.visualization !== "pie") {
    return card;
  }
  const dimension = card.visualizationSettings?.["pie.dimension"];
  const metric = card.visualizationSettings?.["pie.metric"];
  const columns = card.visualizationSettings?.column_settings;
  return {
    query: card.query,
    visualization: "row",
    visualizationSettings: {
      ...(dimension === undefined ? {} : { "graph.dimensions": [dimension].flat() }),
      ...(metric === undefined
        ? {}
        : { "graph.metrics": [metric], series_settings: { [metric]: MEASURE_COLOR } }),
      ...(columns === undefined ? {} : { column_settings: columns }),
    },
  };
}

// Metabase's own words for a chart it can't place.
const AXES_PROMPT = "Which fields do you want to use for the X and Y axes?";

// The preview runs the query itself, where Metabase reads a breakout by a number or a year as one;
// a released app runs it as a saved question, where that column reads as a measure and Metabase
// can't place the axes. A card that doesn't name them shows the released app's prompt here too.
function namesItsAxes(card: MetabaseCard): boolean {
  if (card.visualization === "pie") {
    const settings = card.visualizationSettings;
    return settings?.["pie.dimension"] !== undefined && settings["pie.metric"] !== undefined;
  }
  if (
    card.visualization === "bar" ||
    card.visualization === "line" ||
    card.visualization === "area" ||
    card.visualization === "combo" ||
    card.visualization === "row" ||
    card.visualization === "waterfall"
  ) {
    const settings = card.visualizationSettings;
    return settings?.["graph.dimensions"] !== undefined && settings["graph.metrics"] !== undefined;
  }
  return true;
}

export function Chart({ result, spec, size, shows, window = null }: ChartProps) {
  const narrow = useNarrow();
  const height = chartHeight(size, narrow);
  const { query, error } = result;
  const card = useMemo(
    () => (query === null ? null : cardForWidth(spec(query), narrow)),
    [query, spec, narrow],
  );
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
  if (!namesItsAxes(card)) {
    return (
      <p
        role="alert"
        className="grid place-items-center text-body text-ink-secondary"
        style={{ height }}
      >
        {AXES_PROMPT}
      </p>
    );
  }
  return (
    <ChartFrame height={height} shows={shows} window={frameWindow(window, trend)}>
      {(width, frameHeight) => (
        <StaticQuestion key={card.visualization} card={card} width={width} height={frameHeight} />
      )}
    </ChartFrame>
  );
}
