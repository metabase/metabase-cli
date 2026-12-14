import { Fragment } from "react";

import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

export interface LegendItem {
  name: string;
  // The series color, as the chart draws it: `seriesColors` from src/look.ts, in the chart's order.
  color: string;
  // Its figure, formatted.
  value: string;
}

interface LegendProps {
  items: readonly LegendItem[];
}

// A chart's series, one to a row: its color, its name and its figure. Beside a pie or a stack,
// where Metabase's own legend would crowd the chart.
export function Legend({ items }: LegendProps) {
  return (
    <ul className="flex flex-col">
      {items.map((item) => (
        <li
          key={item.name}
          className="flex items-center gap-2.5 border-b border-border py-2 tabular-nums last:border-0"
        >
          <span
            className="size-2.5 flex-none rounded-xs"
            style={{ background: item.color }}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 font-medium">{item.name}</span>
          <span className="min-w-16 text-right font-semibold">{item.value}</span>
        </li>
      ))}
    </ul>
  );
}

// Holds a legend's place while its rows load.
export function LegendSkeleton() {
  return <Skeleton className="h-45 w-full rounded-lg" />;
}

export interface FigureEntry {
  label: string;
  value: string;
}

interface FigureListProps {
  figures: readonly FigureEntry[];
}

// Named figures that add up, under a rule: gross, discounts and net.
export function FigureList({ figures }: FigureListProps) {
  return (
    <>
      <Separator className="mt-2.5" />
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 pt-2.5 text-label text-ink-secondary tabular-nums">
        {figures.map((figure) => (
          <Fragment key={figure.label}>
            <dt>{figure.label}</dt>
            <dd className="text-right">{figure.value}</dd>
          </Fragment>
        ))}
      </dl>
    </>
  );
}
