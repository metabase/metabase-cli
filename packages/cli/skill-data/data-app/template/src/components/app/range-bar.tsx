import { cn } from "@/lib/utils";
import { useState } from "react";
import { DateRangePopover, useDateFormatter } from "@metabase/embedding-sdk-react/data-app";
import type { DateRangeValue } from "@metabase/embedding-sdk-react/data-app";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { RANGE_PRESETS, lastCompleteDay, windowAttributes } from "@/kit/periods";
import type { RangePick, RangePreset, ShownRange } from "@/kit/periods";

const ALL_TIME = "all";
const CUSTOM = "custom";

interface RangeBarProps {
  // The durations, counted back from the data's last date: 30 days, 3 months, 12 months.
  presets?: readonly RangePreset[];
  value: RangePick;
  onChange: (pick: RangePick) => void;
  // `resolveRange(value, …)`: the days the figures cover; `null` while the data's dates load.
  shown: ShownRange | null;
  // The min and max of the date column, from the page's own question; `null` while they load.
  // The presets wait for them, and `npm run check:render` compares the range's end with the last.
  firstDate: string | null;
  lastDate: string | null;
}

interface CalendarBounds {
  minDate?: string;
  maxDate?: string;
}

// One track of segments, the picked one raised. On a phone the row is the screen's width: each
// segment grows from its own label, so the spare width is shared evenly and every label, Custom's
// range included, keeps the same padding.
const ITEM =
  "h-8 flex-auto px-3 rounded-md text-label font-medium whitespace-nowrap text-ink-secondary hover:bg-surface-hover hover:text-ink aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-sm group-data-[spacing=0]/toggle-group:rounded-md max-sm:h-9 max-sm:px-2 sm:flex-none";

// A custom range's phone label drops the year when both ends share it: "Feb 9 – Mar 18".
const SHORT_FORMAT = "MMM D";
const SHORT_FORMAT_ACROSS_YEARS = "MMM D, YYYY";

function shortFormat(start: string, end: string): string {
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return sameYear ? SHORT_FORMAT : SHORT_FORMAT_ACROSS_YEARS;
}

interface SegmentLabelProps {
  label: string;
  short: string;
}

function SegmentLabel({ label, short }: SegmentLabelProps) {
  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="max-sm:hidden">{label}</span>
    </>
  );
}

// The presets, All time, then Custom, one track: Custom opens the SDK's calendar and, once a range
// is picked, shows it. Every option is one range of whole days, so one `between` filter serves them
// all; a half-picked custom range changes nothing until both ends are set.
export function RangeBar({
  presets = RANGE_PRESETS,
  value,
  onChange,
  shown,
  firstDate,
  lastDate,
}: RangeBarProps) {
  const { formatDateRange } = useDateFormatter();
  const [draft, setDraft] = useState<DateRangeValue>(
    value.kind === "custom" ? [value.start, value.end] : [null, null],
  );
  const loading = firstDate === null || lastDate === null;
  const lastDay = lastDate === null ? null : lastCompleteDay(lastDate);
  const bounds: CalendarBounds = {
    ...(firstDate === null ? {} : { minDate: firstDate.slice(0, 10) }),
    ...(lastDay === null ? {} : { maxDate: lastDay }),
  };
  const picked = value.kind === "preset" ? value.key : value.kind;
  const window =
    shown === null || lastDate === null ? null : { end: shown.end, lastDate, unit: "day" as const };
  // A half-picked range shows as it is; otherwise the calendar opens on the range in view.
  const calendarValue: DateRangeValue =
    draft[0] !== null || shown === null ? draft : [shown.start, shown.end];
  const customLabel =
    value.kind === "custom" ? formatDateRange([value.start, value.end]) || "Custom" : "Custom";
  const customShort =
    value.kind === "custom"
      ? formatDateRange([value.start, value.end], {
          format: shortFormat(value.start, value.end),
        }) || "Custom"
      : "Custom";

  return (
    <div
      role="group"
      aria-label="Date range"
      className="flex min-w-0"
      {...windowAttributes(window)}
    >
      <ToggleGroup
        aria-label="Range"
        value={[picked]}
        disabled={loading}
        onValueChange={(values) => {
          const [key] = values;
          if (key === ALL_TIME) {
            setDraft([null, null]);
            onChange({ kind: "all" });
          } else if (presets.some((preset) => preset.key === key)) {
            setDraft([null, null]);
            onChange({ kind: "preset", key });
          }
        }}
        spacing={0}
        className="min-w-0 gap-0.5 rounded-lg bg-surface-subtle p-0.5 max-sm:w-full"
      >
        {presets.map((preset) => (
          <ToggleGroupItem
            key={preset.key}
            value={preset.key}
            aria-label={preset.label}
            className={ITEM}
          >
            <SegmentLabel label={preset.label} short={preset.short} />
          </ToggleGroupItem>
        ))}
        <ToggleGroupItem value={ALL_TIME} aria-label="All time" className={ITEM}>
          <SegmentLabel label="All time" short="All" />
        </ToggleGroupItem>
        <DateRangePopover
          value={calendarValue}
          onChange={(next) => {
            setDraft(next);
            const [start, end] = next;
            if (start !== null && end !== null) {
              onChange({ kind: "custom", start, end });
            }
          }}
          {...bounds}
        >
          <ToggleGroupItem
            value={CUSTOM}
            aria-label={value.kind === "custom" ? `Custom: ${customLabel}` : "Custom"}
            className={cn(ITEM, "tabular-nums")}
          >
            <SegmentLabel label={customLabel} short={customShort} />
          </ToggleGroupItem>
        </DateRangePopover>
      </ToggleGroup>
    </div>
  );
}
