import { cn } from "@/lib/utils";
import { Children } from "react";
import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import type { Tone } from "@/kit/tones";

const TONE_INK: Record<Tone, string> = {
  positive: "text-positive-ink",
  warning: "text-warning-ink",
  negative: "text-negative-ink",
  info: "text-brand-ink",
  neutral: "text-ink-secondary",
};

export function toneInk(tone: Tone): string {
  return TONE_INK[tone];
}

const COLUMNS: Record<number, string> = {
  2: "md:grid-cols-2",
  3: "md:grid-cols-3",
  4: "md:grid-cols-4",
};

interface KpiRowProps {
  // What a pick in the row drives ("Measure the trend shows"), or what the tiles report.
  label: string;
  // 3 or 4 `KpiTile`s: four across from 900px, two by two under it.
  children: ReactNode;
}

export function KpiRow({ label, children }: KpiRowProps) {
  const columns = COLUMNS[Children.count(children)] ?? "md:grid-cols-4";
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("grid grid-cols-2 gap-2.5 sm:gap-region", columns)}
    >
      {children}
    </div>
  );
}

export interface KpiChange {
  // "+4.2% vs March", "−312 vs March": the sign says the direction without the color.
  text: string;
  // `changeTone(change, higherIsBetter)` from src/kit/tones.ts, or a status's tone.
  tone: Tone;
}

interface KpiTileProps {
  label: string;
  // The formatted figure (`formatMoney`, `formatNumber`); `null` while it loads.
  value: string | null;
  // The line under the value: the change from the previous period, or a status with its tone.
  change?: KpiChange;
  // Said in the value's place when the period has no figure: "No data for April 2026".
  missing?: string;
  // Set both to make the tile the trend's switch: a toggle button that picks what the trend draws.
  pressed?: boolean;
  onPress?: () => void;
}

function LineMark() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 11.5 6 7.5l3 3L14 5" />
    </svg>
  );
}

const TILE =
  "flex min-w-0 flex-col items-stretch rounded-xl bg-surface px-3.5 pt-3.5 pb-3 text-left shadow-card sm:px-5 sm:pt-[18px] sm:pb-4 in-data-[elevation=hairline]:shadow-none in-data-[elevation=hairline]:ring-1 in-data-[elevation=hairline]:ring-border";

const SWITCH =
  "cursor-pointer transition-[translate,box-shadow,background-color] duration-150 ease-out hover:-translate-y-px hover:shadow-card-raised motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink aria-pressed:bg-brand-subtle aria-pressed:shadow-none aria-pressed:ring-[1.5px] aria-pressed:ring-brand aria-pressed:ring-inset";

// A headline number: its label, the value and one line from the data under it.
export function KpiTile({ label, value, change, missing, pressed, onPress }: KpiTileProps) {
  const isSwitch = onPress !== undefined;
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "truncate text-label font-medium text-ink-secondary",
            pressed && "text-brand-ink",
          )}
        >
          {label}
        </span>
        {isSwitch && (
          <span className={cn("text-ink-secondary", pressed && "text-brand-ink")}>
            <LineMark />
          </span>
        )}
      </span>
      {value === null && missing === undefined ? (
        <Skeleton className="mt-1.5 h-[31px] w-28 max-w-full" />
      ) : value === null ? (
        <span className="mt-1.5 flex min-h-[31px] items-center text-body text-ink-secondary">
          {missing}
        </span>
      ) : (
        <span className="mt-1.5 truncate text-figure tabular-nums max-sm:text-[1.375rem]">
          {value}
        </span>
      )}
      {change && (
        <span
          className={cn("mt-1 truncate text-label font-medium tabular-nums", toneInk(change.tone))}
        >
          {change.text}
        </span>
      )}
    </>
  );
  if (isSwitch) {
    const spoken = [label, value ?? missing, change?.text].filter((part) => part !== undefined);
    return (
      <button
        type="button"
        aria-label={spoken.join(", ")}
        aria-pressed={pressed === true}
        onClick={onPress}
        className={cn(TILE, SWITCH)}
      >
        {body}
      </button>
    );
  }
  return <div className={TILE}>{body}</div>;
}
