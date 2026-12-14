import { Button } from "@/components/ui/button";

import { Chevron } from "./data-table";

interface PeriodPickerProps {
  // The period's unit as a reader says it: "month", "week", "quarter".
  unit: string;
  // Every whole period the data covers, oldest first:
  // `bucketsIn(completeWindow({ firstDate, lastDate, unit, count: "all" }), unit)`.
  periods: readonly string[];
  value: string;
  onChange: (period: string) => void;
  // `(period) => formatBucket(period, unit)`.
  format: (period: string) => string;
}

// Step through whole periods one at a time: back, the period, next. Each step names where it
// goes, and stops at either end of the data.
export function PeriodPicker({ unit, periods, value, onChange, format }: PeriodPickerProps) {
  const index = periods.indexOf(value);
  const previous = index > 0 ? periods[index - 1] : null;
  const next = index >= 0 && index < periods.length - 1 ? periods[index + 1] : null;
  const unitLabel = unit.charAt(0).toUpperCase() + unit.slice(1);
  return (
    <div role="group" aria-label={unitLabel} className="flex shrink-0 items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon-lg"
        className="text-ink-secondary pointer-coarse:size-11"
        aria-label={
          previous === null ? `Previous ${unit}` : `Previous ${unit}, ${format(previous)}`
        }
        disabled={previous === null}
        onClick={() => previous !== null && onChange(previous)}
      >
        <Chevron direction="previous" />
      </Button>
      <output
        aria-live="polite"
        className="inline-flex h-9 min-w-33 items-center justify-center rounded-lg border border-border bg-surface px-3.5 text-body font-semibold whitespace-nowrap tabular-nums max-sm:min-w-0 pointer-coarse:h-11"
      >
        <span className="sr-only">{unitLabel}: </span>
        {index >= 0 ? format(value) : "–"}
      </output>
      <Button
        variant="ghost"
        size="icon-lg"
        className="text-ink-secondary pointer-coarse:size-11"
        aria-label={next === null ? `Next ${unit}` : `Next ${unit}, ${format(next)}`}
        disabled={next === null}
        onClick={() => next !== null && onChange(next)}
      >
        <Chevron direction="next" />
      </Button>
    </div>
  );
}
