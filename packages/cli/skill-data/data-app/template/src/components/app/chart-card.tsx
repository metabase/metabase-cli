import { useId } from "react";
import type { ReactNode } from "react";

import { ChartFrame, useNarrow } from "@/kit/ui";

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

export interface ChartBox {
  width: number;
  height: number;
}

interface ChartCardProps {
  // A noun phrase for what it draws: "Net revenue by month".
  title: string;
  // The scope, how to read it, or the picked value: "Apr 2026: $167,393", "One dot per store".
  caption?: ReactNode;
  // A control that changes only this chart, such as a `SegmentedControl`, in the caption's place.
  control?: ReactNode;
  size: ChartSize | TableSize;
  // The chart's values in words, for a screen reader, from rows the page already reads.
  description?: string;
  // What the chart shows when a click can change it, such as the picked measure: it remounts.
  shows?: string;
  // `({ width, height }) => <StaticQuestion … width={width} height={height} />`
  children: (box: ChartBox) => ReactNode;
}

// One Metabase chart in a panel: its head, and a frame that hands the chart its width and the
// height its size sets, held while it loads.
export function ChartCard({
  title,
  caption,
  control,
  size,
  description,
  shows,
  children,
}: ChartCardProps) {
  const narrow = useNarrow();
  const height = chartHeight(size, narrow);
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
        <ChartFrame height={height} shows={shows}>
          {(width) => children({ width, height })}
        </ChartFrame>
      </Panel>
    </section>
  );
}
