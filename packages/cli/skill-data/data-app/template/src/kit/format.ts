// Every formatter shows a missing or non-finite value, or an unreadable date, as "–": `0` is a
// value, `null` is not.
import { MONTHS_PER_QUARTER, calendarDay } from "./periods";
import type { CompleteWindow, DateValue, PeriodUnit } from "./periods";

export const MISSING = "–";

const LOCALE = "en-US";

type NumberValue = number | null | undefined;

const moneyFormat = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "USD" });
const percentFormat = new Intl.NumberFormat(LOCALE, { style: "percent", maximumFractionDigits: 1 });
const dayFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeZone: "UTC" });
const monthDayFormat = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const monthFormat = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function isNumber(value: NumberValue): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// A negative value that rounds to zero is shown as zero, with no minus sign.
function formatSize(value: NumberValue, format: (size: number) => string): string {
  if (!isNumber(value)) {
    return MISSING;
  }
  const zero = format(0);
  return format(Math.abs(value)) === zero ? zero : format(value);
}

// Counts as integers; pass `fractionDigits` for an average or a rate.
export function formatNumber(value: NumberValue, fractionDigits = 0): string {
  return formatSize(value, (size) =>
    size.toLocaleString(LOCALE, {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }),
  );
}

export function formatMoney(value: NumberValue): string {
  return formatSize(value, (size) => moneyFormat.format(size));
}

// Takes a fraction (0.125 is "12.5%"), and only for a column the schema or the user calls a percentage.
export function formatPercent(value: NumberValue): string {
  return formatSize(value, (size) => percentFormat.format(size));
}

const MINUS = "\u2212";

// A change with its sign, "+4", "−$46.90" or "0", where `format` writes the size of the change.
export function formatSigned(
  value: NumberValue,
  format: (magnitude: number) => string = formatNumber,
): string {
  if (!isNumber(value)) {
    return MISSING;
  }
  const magnitude = format(Math.abs(value));
  if (magnitude === format(0)) {
    return magnitude;
  }
  return `${value > 0 ? "+" : MINUS}${magnitude}`;
}

function formatDate(value: DateValue | null | undefined, format: Intl.DateTimeFormat): string {
  if (value === null || value === undefined) {
    return MISSING;
  }
  const day = calendarDay(value);
  return day ? format.format(day) : MISSING;
}

// "May 1, 2026", the day the value is written with.
export function formatDay(value: DateValue | null | undefined): string {
  return formatDate(value, dayFormat);
}

// "Jan 1 – Dec 31, 2025": the days a `completeWindow` covers; "Apr 5, 2026" for one day.
export function formatWindow(window: CompleteWindow | null | undefined): string {
  if (window === null || window === undefined) {
    return MISSING;
  }
  const first = calendarDay(window.firstBucket);
  const last = calendarDay(window.lastDay);
  if (!first || !last) {
    return MISSING;
  }
  if (first.getTime() === last.getTime()) {
    return dayFormat.format(last);
  }
  const sameYear = first.getUTCFullYear() === last.getUTCFullYear();
  const start = sameYear ? monthDayFormat.format(first) : dayFormat.format(first);
  return `${start} – ${dayFormat.format(last)}`;
}

// One bucket, by its start: "Apr 2026", "Q2 2026", "Week of Apr 5, 2026", "Apr 5, 2026".
export function formatBucket(bucket: string, unit: PeriodUnit): string {
  const day = calendarDay(bucket);
  if (!day) {
    return MISSING;
  }
  switch (unit) {
    case "day": {
      return dayFormat.format(day);
    }
    case "week": {
      return `Week of ${dayFormat.format(day)}`;
    }
    case "month": {
      return monthFormat.format(day);
    }
    case "quarter": {
      return `Q${Math.floor(day.getUTCMonth() / MONTHS_PER_QUARTER) + 1} ${day.getUTCFullYear()}`;
    }
  }
}
