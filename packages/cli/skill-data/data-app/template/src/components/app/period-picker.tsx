import { cn } from "@/lib/utils";
import { useEffect, useId, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { bucketEnd, calendarDay, windowAttributes } from "@/kit/periods";
import type { PeriodUnit } from "@/kit/periods";

import { Chevron } from "./data-table";

interface PeriodPickerProps {
  // The period's unit, as a reader says it too: "month", "week", "quarter".
  unit: PeriodUnit;
  // Every whole period the data covers, oldest first:
  // `bucketsIn(completeWindow({ firstDate, lastDate, unit, count: "all" }), unit)`.
  periods: readonly string[];
  // The data's last date, the max of the min and max question; `null` while it loads.
  // `npm run check:render` compares the picked period's end with it.
  lastDate: string | null;
  value: string;
  onChange: (period: string) => void;
  // `(period) => formatBucket(period, unit)`.
  format: (period: string) => string;
  // A period's short name in the panel, under its year: "Apr". `format` by default.
  brief?: (period: string) => string;
}

interface YearGroup {
  year: string;
  periods: string[];
}

// Periods are ISO dates, so the first four characters are the year.
function byYear(periods: readonly string[]): YearGroup[] {
  const groups: YearGroup[] = [];
  for (const period of periods) {
    const year = period.slice(0, 4);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.year === year) {
      last.periods.push(period);
    } else {
      groups.push({ year, periods: [period] });
    }
  }
  return groups;
}

// Step through whole periods one at a time, back and next, each step naming where it goes; the
// period itself opens a panel of every period by year. The panel is the app's own, its keys
// handled on the picker: the data-app sandbox unmounts an app that listens on the document, as
// shadcn's Popover does.
export function PeriodPicker({
  unit,
  periods,
  lastDate,
  value,
  onChange,
  format,
  brief = format,
}: PeriodPickerProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pickedRef = useRef<HTMLButtonElement>(null);
  const index = periods.indexOf(value);
  const previous = index > 0 ? periods[index - 1] : null;
  const next = index >= 0 && index < periods.length - 1 ? periods[index + 1] : null;
  const unitLabel = unit.charAt(0).toUpperCase() + unit.slice(1);
  const shown = index >= 0 ? format(value) : "–";
  // Periods named by their first day, as `bucketsIn` gives them, say where they end.
  const window =
    index >= 0 && lastDate !== null && calendarDay(value) !== null
      ? { end: bucketEnd(value, unit), lastDate }
      : null;

  useEffect(() => {
    if (open) {
      pickedRef.current?.focus();
    }
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      close();
    }
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setOpen(false);
    }
  };

  return (
    <div
      role="group"
      aria-label={unitLabel}
      className="relative flex shrink-0 items-center gap-0.5"
      {...windowAttributes(window)}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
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
      <Button
        ref={triggerRef}
        variant="outline"
        className="min-w-33 tabular-nums max-sm:min-w-0 pointer-coarse:h-11"
        aria-label={`${unitLabel}: ${shown}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((isOpen) => !isOpen)}
      >
        <span aria-live="polite">{shown}</span>
      </Button>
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
      {open && (
        <Card
          id={panelId}
          role="dialog"
          aria-label={`Choose a ${unit}`}
          className="fixed top-16 right-3 left-3 z-30 gap-3 p-4 shadow-card-raised sm:absolute sm:top-full sm:right-0 sm:left-auto sm:mt-2 sm:w-80"
        >
          {byYear(periods).map((group) => (
            <div key={group.year}>
              <p className="mb-1.5 text-label font-semibold text-ink-secondary tabular-nums">
                {group.year}
              </p>
              <div className="grid grid-cols-4 gap-1">
                {group.periods.map((period) => {
                  const picked = period === value;
                  return (
                    <Button
                      key={period}
                      ref={picked ? pickedRef : undefined}
                      variant="ghost"
                      size="sm"
                      aria-label={format(period)}
                      aria-pressed={picked}
                      className={cn(
                        "px-0 font-normal pointer-coarse:h-11",
                        picked && "bg-primary text-primary-foreground hover:bg-primary",
                      )}
                      onClick={() => {
                        onChange(period);
                        close();
                      }}
                    >
                      {brief(period)}
                    </Button>
                  );
                })}
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
