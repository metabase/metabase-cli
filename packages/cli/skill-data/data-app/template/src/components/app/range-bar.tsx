import { cn } from "@/lib/utils";
import { useState } from "react";
import { DateRangePopover, useDateFormatter } from "@metabase/embedding-sdk-react/data-app";
import type { DateRangeValue } from "@metabase/embedding-sdk-react/data-app";

import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { RANGE_PRESETS, lastCompleteDay, windowAttributes } from "@/kit/periods";
import type { RangePick, RangePreset, ShownRange } from "@/kit/periods";

const ALL_TIME = "all";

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

const ITEM =
  "h-8 px-3 rounded-md text-label font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-sm group-data-[spacing=0]/toggle-group:rounded-md max-sm:h-9";

// The presets, All time, then Custom through the SDK's calendar. Every option is one range of
// whole days, so one `between` filter serves them all; a half-picked custom range changes
// nothing until both ends are set.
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
  const window = shown === null || lastDate === null ? null : { end: shown.end, lastDate };
  // A half-picked range shows as it is; otherwise the calendar opens on the range in view.
  const calendarValue: DateRangeValue =
    draft[0] !== null || shown === null ? draft : [shown.start, shown.end];
  const customLabel =
    value.kind === "custom" ? formatDateRange([value.start, value.end]) || "Custom" : "Custom";

  return (
    <div
      role="group"
      aria-label="Date range"
      className="flex shrink-0 flex-wrap items-center gap-1"
      {...windowAttributes(window)}
    >
      <ToggleGroup
        aria-label="Range"
        value={[picked]}
        disabled={loading}
        onValueChange={(values) => {
          const [key] = values;
          setDraft([null, null]);
          if (key === ALL_TIME) {
            onChange({ kind: "all" });
          } else if (presets.some((preset) => preset.key === key)) {
            onChange({ kind: "preset", key });
          }
        }}
        spacing={0}
        className="gap-0.5 rounded-lg bg-surface-subtle p-0.5"
      >
        {presets.map((preset) => (
          <ToggleGroupItem key={preset.key} value={preset.key} className={ITEM}>
            {preset.label}
          </ToggleGroupItem>
        ))}
        <ToggleGroupItem value={ALL_TIME} className={ITEM}>
          All time
        </ToggleGroupItem>
      </ToggleGroup>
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
        <Button
          variant="outline"
          size="sm"
          disabled={loading}
          aria-pressed={value.kind === "custom"}
          className={cn("tabular-nums", value.kind === "custom" && "border-primary text-ink")}
        >
          {customLabel}
        </Button>
      </DateRangePopover>
    </div>
  );
}
