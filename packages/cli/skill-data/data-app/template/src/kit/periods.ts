// Windows anchored to the data's own dates, never to today: the data may end months ago.
const PERIOD_UNITS = ["day", "week", "month", "quarter"] as const;
export type PeriodUnit = (typeof PERIOD_UNITS)[number];

export function isPeriodUnit(value: string): value is PeriodUnit {
  return PERIOD_UNITS.some((unit) => unit === value);
}

// A date as the data writes it. A `Date` is refused: read in the viewer's time zone, it can name
// another day than the string it was made from.
export type DateValue = string;

interface CompleteWindowOptions {
  // The data's last date: the `max` of the date column.
  lastDate: DateValue | null | undefined;
  unit: PeriodUnit;
  // How many complete buckets, counting back from the last one, or "all" of them back to
  // `firstDate`, for a picker of one period at a time.
  count: number | "all";
  // The data's first date (`min`), so a long window drops a partial first bucket; `null` while it
  // loads.
  firstDate?: DateValue | null;
}

// Every value is a `YYYY-MM-DD` string.
export interface CompleteWindow {
  // `filter(column, "between", [firstBucket, lastBucket])` on a question broken out by the unit.
  firstBucket: string;
  lastBucket: string;
  // `filter(column, "between", [firstBucket, lastDay])` on a rows question.
  lastDay: string;
}

const DAY_MS = 86_400_000;
const DAYS_PER_WEEK = 7;
export const MONTHS_PER_QUARTER = 3;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})/;
const ISO_TIME = /[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?/;

// `Date.UTC` reads a year from 0 to 99 as 1900 to 1999; `setUTCFullYear` keeps it as written.
function utcDay(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

// The calendar day a value names, at UTC midnight: the day it is written with, whatever its
// offset, so "2026-05-01T23:00:00-07:00" is May 1 in every viewer's time zone. A day the
// calendar lacks, such as "2026-02-30", is `null` rather than the day it would roll over to.
export function calendarDay(value: DateValue): Date | null {
  const match = ISO_DAY.exec(value);
  if (!match) {
    return null;
  }
  const [, year, month, day] = match.map(Number);
  const date = utcDay(year, month - 1, day);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

// A value past midnight means the data stops, or starts, partway through that day.
function hasTimeOfDay(value: DateValue): boolean {
  const match = ISO_TIME.exec(value);
  return match !== null && match.slice(1).some((part) => part !== undefined && Number(part) > 0);
}

function requireDay(value: DateValue): Date {
  const day = calendarDay(value);
  if (!day) {
    throw new RangeError(`Not a date: ${value}`);
  }
  return day;
}

function addDays(day: Date, days: number): Date {
  return new Date(day.getTime() + days * DAY_MS);
}

// The whole day nearest a value's day, `step` days on when the value stops or starts partway
// through it.
function wholeDay(value: DateValue, day: Date, step: 1 | -1): Date {
  return hasTimeOfDay(value) ? addDays(day, step) : day;
}

// Weeks start on Sunday, Metabase's default start of the week.
function bucketStart(day: Date, unit: PeriodUnit): Date {
  const year = day.getUTCFullYear();
  const month = day.getUTCMonth();
  switch (unit) {
    case "day": {
      return day;
    }
    case "week": {
      return addDays(day, -day.getUTCDay());
    }
    case "month": {
      return utcDay(year, month, 1);
    }
    case "quarter": {
      return utcDay(year, month - (month % MONTHS_PER_QUARTER), 1);
    }
  }
}

function addBuckets(start: Date, unit: PeriodUnit, count: number): Date {
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth();
  switch (unit) {
    case "day": {
      return addDays(start, count);
    }
    case "week": {
      return addDays(start, count * DAYS_PER_WEEK);
    }
    case "month": {
      return utcDay(year, month + count, 1);
    }
    case "quarter": {
      return utcDay(year, month + count * MONTHS_PER_QUARTER, 1);
    }
  }
}

function isoDay(day: Date): string {
  return day.toISOString().slice(0, 10);
}

function lastDayOf(bucket: Date, unit: PeriodUnit): Date {
  return addDays(addBuckets(bucket, unit, 1), -1);
}

// The last `count` complete buckets up to the data's last date, or `null` while that date is
// missing or when no complete bucket fits. A partial last bucket is never included, and a partial
// first bucket only when `firstDate` is given. Throws `RangeError` for an unreadable date, a
// `count` below 1, or "all" with no `firstDate`.
export function completeWindow({
  lastDate,
  unit,
  count,
  firstDate,
}: CompleteWindowOptions): CompleteWindow | null {
  if (count === "all" && firstDate === undefined) {
    throw new RangeError('count "all" needs firstDate, the data\'s first date');
  }
  if (count !== "all" && (!Number.isInteger(count) || count < 1)) {
    throw new RangeError(`count must be a whole number of buckets, 1 or more: ${count}`);
  }
  // Null while the min and max question loads, or when the data has no rows.
  if (lastDate === null || lastDate === undefined || (count === "all" && firstDate === null)) {
    return null;
  }

  const lastWholeDay = wholeDay(lastDate, requireDay(lastDate), -1);
  const containing = bucketStart(lastWholeDay, unit);
  const containingIsComplete =
    addBuckets(containing, unit, 1).getTime() === addDays(lastWholeDay, 1).getTime();
  const lastBucket = containingIsComplete ? containing : addBuckets(containing, unit, -1);

  let firstBucket = count === "all" ? lastBucket : addBuckets(lastBucket, unit, -(count - 1));
  if (firstDate !== null && firstDate !== undefined) {
    const firstCompleteDay = wholeDay(firstDate, requireDay(firstDate), 1);
    const starting = bucketStart(firstCompleteDay, unit);
    const firstCompleteBucket =
      starting.getTime() < firstCompleteDay.getTime() ? addBuckets(starting, unit, 1) : starting;
    if (count === "all" || firstCompleteBucket.getTime() > firstBucket.getTime()) {
      firstBucket = firstCompleteBucket;
    }
  }
  if (firstBucket.getTime() > lastBucket.getTime()) {
    return null;
  }

  return {
    firstBucket: isoDay(firstBucket),
    lastBucket: isoDay(lastBucket),
    lastDay: isoDay(lastDayOf(lastBucket, unit)),
  };
}

// The start of every bucket in a window, oldest first, for a picker of one period at a time.
export function bucketsIn(window: CompleteWindow | null, unit: PeriodUnit): string[] {
  if (window === null) {
    return [];
  }
  const last = requireDay(window.lastBucket).getTime();
  const buckets: string[] = [];
  for (let start = requireDay(window.firstBucket); start.getTime() <= last; ) {
    buckets.push(isoDay(start));
    start = addBuckets(start, unit, 1);
  }
  return buckets;
}

// A bucket's last day: `filter(column, "between", [bucket, bucketEnd(bucket, unit)])` picks one
// period on a rows question. Throws `RangeError` for an unreadable bucket.
export function bucketEnd(bucket: string, unit: PeriodUnit): string {
  return isoDay(lastDayOf(requireDay(bucket), unit));
}

// The data's last whole day: its last date, or the day before when the data stops partway
// through it ("2026-05-01T05:59" ends on April 30). `null` for no date.
export function lastCompleteDay(lastDate: DateValue): string | null {
  const day = calendarDay(lastDate);
  return day === null ? null : isoDay(wholeDay(lastDate, day, -1));
}

// The last day of the `unit` holding `day`: "2026-04-30" by week is "2026-05-02", its Saturday.
// `null` for no date.
export function lastDayOfBucket(day: DateValue, unit: PeriodUnit): string | null {
  const calendar = calendarDay(day);
  return calendar === null ? null : bucketEnd(isoDay(bucketStart(calendar, unit)), unit);
}

// What the element that shows a window says about it: the last day the window covers, the data's
// last date as the page's min and max question read it, and the unit the window is counted in, a
// trend's bucket ("day" for a range of days).
export interface WindowEnd {
  end: string;
  lastDate: string;
  unit: PeriodUnit;
}

export interface WindowAttributes {
  "data-window-end"?: string;
  "data-last-date"?: string;
  "data-window-unit"?: PeriodUnit;
}

// Spread on the element that shows the window. Nothing while the window or the date is loading.
export function windowAttributes(window: WindowEnd | null): WindowAttributes {
  return window === null
    ? {}
    : {
        "data-window-end": window.end,
        "data-last-date": window.lastDate,
        "data-window-unit": window.unit,
      };
}

// The last `count` whole buckets of `unit`, counted back from the data's last date.
export interface RangePreset {
  key: string;
  label: string;
  // The label for a narrow row: "3M".
  short: string;
  unit: PeriodUnit;
  count: number;
}

export const RANGE_PRESETS: readonly RangePreset[] = [
  { key: "30d", label: "30 days", short: "30D", unit: "day", count: 30 },
  { key: "3m", label: "3 months", short: "3M", unit: "month", count: 3 },
  { key: "12m", label: "12 months", short: "12M", unit: "month", count: 12 },
];

export interface PresetPick {
  kind: "preset";
  key: string;
}

export interface AllPick {
  kind: "all";
}

export interface CustomPick {
  kind: "custom";
  start: string;
  end: string;
}

// A preset by its key, every whole day of the data, or a range the reader picked, both ends set.
export type RangePick = PresetPick | AllPick | CustomPick;

// Inclusive `YYYY-MM-DD` days: `filter(column, "between", [start, end])` on a rows question.
export interface DayRange {
  start: string;
  end: string;
}

export interface ShownRange extends DayRange {
  // The range just before it, of the same length (for a preset, the same number of whole
  // buckets), for each figure's change; `null` for All time, and when the data doesn't reach back that far.
  previous: DayRange | null;
  // The trend's bucket, following the range's length (a month by day, three months by week), and
  // the trend's window: the whole buckets inside the range, so its last point is never partial.
  trendUnit: PeriodUnit;
  trend: CompleteWindow | null;
}

interface RangeData {
  presets: readonly RangePreset[];
  // The min and max of the date column; `null` while they load.
  firstDate: string | null;
  lastDate: string | null;
}

// The longest range, in days, that each trend bucket suits; longer ranges use quarters.
const TREND_UNITS: readonly [number, PeriodUnit][] = [
  [31, "day"],
  [183, "week"],
  [1096, "month"],
];

export function trendUnitFor(days: number): PeriodUnit {
  return TREND_UNITS.find(([longest]) => days <= longest)?.[1] ?? "quarter";
}

function daysBetween(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
}

// The days a pick shows, the range before it and the trend inside it; `null` while the data's
// dates load, for an unknown preset, for a preset with no whole bucket in the data, and for a
// custom range that starts after the data's last whole day.
export function resolveRange(
  pick: RangePick,
  { presets, firstDate, lastDate }: RangeData,
): ShownRange | null {
  if (firstDate === null || lastDate === null) {
    return null;
  }
  const allDays = completeWindow({ lastDate, firstDate, unit: "day", count: "all" });
  if (allDays === null) {
    return null;
  }
  const picked = pickedDays(pick, presets, { firstDate, lastDate, allDays });
  if (picked === null) {
    return null;
  }
  const { start, end, previous } = picked;
  // A custom range may start before the data: its trend covers only the days the data has.
  const trendStart = start < allDays.firstBucket ? allDays.firstBucket : start;
  const trendUnit = trendUnitFor(daysBetween(requireDay(trendStart), requireDay(end)));
  return {
    start,
    end,
    // A range before the data's first whole day has nothing to compare with.
    previous: previous !== null && previous.start >= allDays.firstBucket ? previous : null,
    trendUnit,
    trend: completeWindow({ lastDate: end, firstDate: trendStart, unit: trendUnit, count: "all" }),
  };
}

interface DataDays {
  firstDate: string;
  lastDate: string;
  // Every whole day of the data.
  allDays: CompleteWindow;
}

interface PickedDays extends DayRange {
  previous: DayRange | null;
}

function pickedDays(
  pick: RangePick,
  presets: readonly RangePreset[],
  { firstDate, lastDate, allDays }: DataDays,
): PickedDays | null {
  switch (pick.kind) {
    case "all": {
      return { start: allDays.firstBucket, end: allDays.lastBucket, previous: null };
    }
    case "custom": {
      // A range picked past the data's last whole day stops there, so its last day is never partial.
      const end = pick.end < allDays.lastBucket ? pick.end : allDays.lastBucket;
      if (pick.start > end) {
        return null;
      }
      const start = requireDay(pick.start);
      const days = daysBetween(start, requireDay(end));
      return {
        start: pick.start,
        end,
        previous: { start: isoDay(addDays(start, -days)), end: isoDay(addDays(start, -1)) },
      };
    }
    case "preset": {
      const preset = presets.find((candidate) => candidate.key === pick.key);
      if (preset === undefined) {
        return null;
      }
      const { unit, count } = preset;
      const window = completeWindow({ lastDate, firstDate, unit, count });
      if (window === null) {
        return null;
      }
      const first = requireDay(window.firstBucket);
      return {
        start: window.firstBucket,
        end: window.lastDay,
        // The same number of whole buckets just before: Nov to Jan for Feb to Apr.
        previous: {
          start: isoDay(addBuckets(first, unit, -count)),
          end: isoDay(addDays(first, -1)),
        },
      };
    }
  }
}
